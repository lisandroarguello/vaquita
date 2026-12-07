import type { ImagenParaElModelo } from './imagen.js'

/**
 * La frontera de la ingesta: lo unico que el resto del sistema sabe de un LLM.
 *
 * Es una interfaz de una sola funcion a proposito. Todo lo que se puede decidir
 * sin hablar con un modelo —el filtro de datos sensibles, la espera maxima, la
 * clasificacion del error, el parseo y la validacion— vive del lado de
 * `extraer_borrador.ts` y no adentro de cada proveedor. Si manda el proveedor,
 * cada proveedor nuevo trae su propia version de esas cinco cosas y tres de
 * ellas van a estar mal.
 *
 * Que sea una interfaz y no una clase concreta es lo que hace testeable algo no
 * deterministico: los tests inyectan proveedores que contestan basura, que
 * tardan para siempre, que tiran un 429 o que ignoran la señal de aborto. Nada
 * de eso se puede provocar a voluntad contra una API de verdad.
 */

/**
 * El pedido ya viene **filtrado y armado**: el proveedor no decide el prompt ni
 * vuelve a filtrar. Un proveedor que armara su propio prompt haria que cambiar
 * de modelo cambie lo que se extrae, y la comparacion entre dos proveedores
 * dejaria de significar nada.
 */
export interface PedidoDeExtraccion {
  sistema: string
  usuario: string

  /**
   * ING-3. Cuando viene, el proveedor la manda **junto** con `usuario` en el
   * mismo turno: es la foto sobre la que la instruccion habla, no un pedido
   * aparte. Opcional y no un segundo metodo `extraerDeImagen` a proposito: la
   * espera maxima, la clasificacion del error y el parseo son los mismos, y
   * duplicar el metodo duplicaria tambien los dos proveedores de test.
   */
  imagen?: ImagenParaElModelo
}

export interface ProveedorDeLlm {
  /** Para el log y para el campo `proveedor` de la respuesta degradada. */
  readonly nombre: string

  /**
   * Devuelve el **texto crudo** del modelo, sin parsear.
   *
   * Que devuelva texto y no un borrador ya validado no es pereza: el parseo y
   * la validacion son identicos para todos los proveedores y son la parte
   * donde esta el riesgo (ING-1). Dejarlos adentro del proveedor seria tener
   * esa logica repetida por cada modelo, y mockeada en los tests justo donde
   * mas importa que sea la de verdad.
   *
   * La `señal` se respeta: cuando se aborta, el pedido se corta y la promesa
   * rechaza. `extraer_borrador.ts` igual no confia en eso —resuelve la espera
   * por carrera— porque una libreria que ignore la señal no deberia poder
   * colgar la respuesta al usuario.
   */
  extraer(pedido: PedidoDeExtraccion, señal: AbortSignal): Promise<string>
}
