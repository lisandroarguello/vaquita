import { test } from '@japa/runner'
import { montoAparece, bajarConfianzaSiElMontoNoEsta } from '#ingesta/confianza'
import type { BorradorDeGasto } from '#ingesta/esquema_borrador'

/**
 * ING-4 — la regla determinista sobre la confianza del monto.
 *
 * El modelo informa su propia confianza, y encima de eso va una regla que **no
 * le pregunta**: si el monto no aparece textualmente en la entrada, la confianza
 * baja a `baja` sin importar lo que el modelo haya dicho.
 *
 * Por que esto existe: un modelo pone "alta" en casi todo, incluso cuando
 * dedujo el numero. Y el monto es el unico campo del borrador donde equivocarse
 * es equivocarse con dinero. La regla convierte una parte de ING-4 en algo que
 * **se puede testear sin el modelo**, que es justamente lo que un criterio de
 * confianza necesita para no ser decorativo.
 *
 * **Solo baja, nunca sube.** Si el modelo dijo "baja" y el numero esta
 * textualmente, se queda en "baja": el que dedujo fue el modelo y sabe algo que
 * esta regla no puede ver. Una regla que ademas subiera confianza estaria
 * sobreescribiendo al unico que leyo el texto completo.
 */

const borradorCon = (cents: number, confianza: 'alta' | 'media' | 'baja'): BorradorDeGasto => ({
  descripcion: { valor: 'Un gasto', confianza: 'alta' },
  monto_cents: { valor: cents, confianza },
  fecha: null,
  pagador: null,
})

test.group('ING-4 | cuando el monto esta en el texto', () => {
  test('con separador de miles y decimales', ({ assert }) => {
    assert.isTrue(montoAparece('Consumo en COTO por $ 15.450,00', 1_545_000))
  })

  test('sin centavos y con separador de miles', ({ assert }) => {
    assert.isTrue(montoAparece('Debito automatico ABL $ 4.830', 483_000))
  })

  test('como numero pelado, que se lee en pesos', ({ assert }) => {
    assert.isTrue(montoAparece('puse 15450 en el super', 1_545_000))
  })

  test('en formato ingles, como lo manda una plataforma', ({ assert }) => {
    /**
     * `18,900.00` con la coma de miles. Si el parseo fuera solo a la argentina,
     * este monto —correctamente extraido— se marcaria como dudoso, y un aviso
     * que salta sobre lo que estaba bien es un aviso que el usuario aprende a
     * ignorar.
     */
    assert.isTrue(montoAparece('Your payment of ARS 18,900.00 to AIRBNB', 1_890_000))
  })

  test('cuando un solo separador es ambiguo, vale cualquiera de las dos lecturas', ({ assert }) => {
    /**
     * `15,45` puede ser quince pesos con cuarenta y cinco, o quince mil
     * cuatrocientos cincuenta con la coma de miles. La regla acepta las dos:
     * ante la duda **no** baja la confianza. Equivocarse para el lado de avisar
     * de mas es el error que apaga el chequeo.
     */
    assert.isTrue(montoAparece('salio 15,45', 1_545))
    assert.isTrue(montoAparece('salio 15,45', 154_500))
  })

  test('aunque el numero este pegado a otros caracteres', ({ assert }) => {
    assert.isTrue(montoAparece('total:$15.450,00(con propina)', 1_545_000))
  })
})

test.group('ING-4 | cuando no esta', () => {
  test('un monto que el modelo armo juntando palabras y digitos', ({ assert }) => {
    /**
     * Este caso es real y sale de las fixtures de ING-2: la entrada dice "12450
     * con cincuenta" y el monto correcto es 1.245.050 centavos. El modelo
     * acerto —junto el numero con las palabras— y aun asi la confianza baja,
     * **y esta bien que baje**: el numero final no esta escrito en ningun lado
     * y es exactamente el caso que conviene que una persona mire.
     */
    assert.isFalse(montoAparece('puse yo la nafta de la ida, 12450 con cincuenta', 1_245_050))
  })

  test('un texto sin ningun numero', ({ assert }) => {
    assert.isFalse(montoAparece('pague yo el asado del domingo', 1_000_000))
  })

  test('un monto que no es ninguno de los numeros del texto', ({ assert }) => {
    // El caso que la regla existe para agarrar: el modelo invento un numero.
    assert.isFalse(montoAparece('Peaje $ 2.200,00 y nafta $ 8.000,00', 1_020_000))
  })

  test('los digitos de una fecha no cuentan como monto', ({ assert }) => {
    /**
     * `28/11/2026` tiene numeros, y si se tomaran como candidatos, un modelo que
     * devuelva 2026 pesos pasaria como "textualmente presente". Los separadores
     * de fecha no son separadores de miles ni de decimales.
     */
    assert.isFalse(montoAparece('Consumo del 28/11/2026', 202_600))
  })

  test('lo que quedo enmascarado no aporta numeros', ({ assert }) => {
    // Despues del filtro de ING-7 el CBU es `[cbu]`: no hay digitos que
    // confundir con un monto, que es un efecto colateral deseable del orden de
    // la tuberia (filtrar primero, ajustar confianza despues).
    assert.isFalse(montoAparece('Transferi a [cbu] por el super', 1_700_000))
  })
})

test.group('ING-4 | la regla solo baja', () => {
  test('el monto ausente baja la confianza aunque el modelo diga alta', ({ assert }) => {
    const ajustado = bajarConfianzaSiElMontoNoEsta(
      borradorCon(1_020_000, 'alta'),
      'Peaje $ 2.200,00'
    )
    assert.equal(ajustado.monto_cents.confianza, 'baja')
  })

  test('el monto presente no sube la confianza que el modelo bajo', ({ assert }) => {
    const ajustado = bajarConfianzaSiElMontoNoEsta(borradorCon(1_545_000, 'baja'), '$ 15.450,00')
    assert.equal(ajustado.monto_cents.confianza, 'baja')
  })

  test('el monto presente deja intacta la confianza alta', ({ assert }) => {
    const ajustado = bajarConfianzaSiElMontoNoEsta(borradorCon(1_545_000, 'alta'), '$ 15.450,00')
    assert.equal(ajustado.monto_cents.confianza, 'alta')
  })

  test('no toca los otros campos ni el valor del monto', ({ assert }) => {
    const original = borradorCon(1_020_000, 'alta')
    const ajustado = bajarConfianzaSiElMontoNoEsta(original, 'sin numeros')
    assert.equal(ajustado.monto_cents.valor, 1_020_000)
    assert.equal(ajustado.descripcion.confianza, 'alta')
    // Y no muta el que recibio: el borrador original sigue sirviendo para
    // comparar que cambio la regla, que es lo que se va a querer loguear.
    assert.equal(original.monto_cents.confianza, 'alta')
  })
})
