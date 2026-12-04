# Flujos y numeración documental

[← Visión general](overview.md) · Relacionados: [Impresión](printing-module.md) · [Clientes empresa](clientes-empresas.md)

## Principio

El `id` de SQLite es una llave técnica y nunca debe presentarse como el número
oficial de un documento nuevo. Las familias documentales usan correlativos
independientes:

| Documento | Prefijo | Cuándo se emite |
|---|---:|---|
| Factura al contado | `FAC-` | Instalaciones nuevas sin facturas importadas |
| Factura a crédito | `FCR-` | Instalaciones nuevas sin facturas importadas |
| Factura con historial migrado | número histórico, sin prefijo | Continúa la secuencia compartida del sistema anterior |
| Cotización | `COT-` | Al guardar una cotización |
| Nota de crédito | `NCR-` | Al procesar una devolución |
| Abono | `ABO-` | Al registrar un pago sobre CxC |
| Recibo | `REC-` | Al cobrar una factura al contado |
| Pago a proveedor | `PPR-` | Al pagar un gasto o cuenta por pagar |
| Conduce | `CON-` | Al crear una nota de entrega |
| Reporte impreso/PDF | `REP-` | Al confirmar impresión o guardado del reporte |

Los NCF no forman parte de este contador. Continúan saliendo exclusivamente de
los rangos autorizados en `ncf_sequences`.

## Persistencia y auditoría

- `document_sequences` guarda el último número de cada familia.
- `document_issues` relaciona el correlativo con su registro de origen.
- Como regla general, un número emitido y anulado permanece consumido.
- Excepción comercial controlada: una factura **nativa**, de **Consumidor
  Final**, **sin NCF ni e-CF** puede usar “Anular y registrar nuevamente”. El
  mismo número interno pasa únicamente a su reemplazo vinculado; no queda libre
  para cualquier venta siguiente. La factura anulada permanece en la base y
  `document_reuse_log` conserva origen, reemplazo, usuario, motivo y fecha.
- La excepción no aplica a documentos importados, clientes registrados,
  recibos, abonos, notas de crédito, cotizaciones, conduces ni reportes. El
  recibo del reemplazo siempre recibe un correlativo `REC-` nuevo.
- Los documentos importados conservan su número histórico.
- Si existen facturas importadas con un número histórico válido, las nuevas
  facturas de contado y crédito comparten esa misma secuencia. Velo parte del
  número mayor importado más uno; por ejemplo, después de `00002363` emite
  `00002364`.
- `FAC-` y `FCR-` se mantienen como comportamiento predeterminado únicamente
  para negocios sin historial importado.
- En el historial de Ventas se conserva además la referencia corta reconocida
  por el personal (`#2499`, por ejemplo). Las ventas nativas muestran debajo su
  correlativo Velo (`FAC-000004`); las migradas se identifican como
  `Importada de FAPRO` y priorizan su número histórico.
- Las cotizaciones nuevas no mueven inventario, caja, crédito ni contabilidad.
- En el Punto de Venta, “Agregar envío u otro cargo” se mantiene separado de los
  artículos del carrito. El concepto aparece en **Cargos adicionales**, se suma
  al total y se guarda e imprime en factura, cotización y conduce; una
  cotización o un conduce continúan sin mover inventario, caja, crédito ni
  contabilidad.
- El selector **Conduce** del POS guarda directamente una nota de entrega en
  `delivery_notes`. No cobra, no calcula impuestos y no mueve inventario. Solo
  admite productos vinculados al inventario para que puedan facturarse después.
- Desde el detalle del conduce, **Convertir a venta** permite escoger cantidades
  pendientes y abre Punto de Venta con el cliente, artículos, precios y cargos
  del conduce. El documento conserva su estado hasta confirmar la factura.
- Las conversiones parciales se enlazan por línea. El cargo pendiente se aplica
  una sola vez, en la primera factura confirmada; los intentos repetidos no
  duplican venta, inventario ni cargo. Al completar todas las cantidades, el
  conduce cambia a `facturado`. Si se anula una factura vinculada, se liberan
  únicamente sus cantidades y cargos para mantener la trazabilidad.
- Administrador y superadministrador pueden anular un conduce desde el listado o
  desde su detalle. El motivo es obligatorio, el documento permanece almacenado
  y su número `CON-` no vuelve a utilizarse.
- Eliminar una cotización la retira inmediatamente de la operación y conserva
  solo su correlativo y el evento de auditoría.

## ITBIS por factura

En Configuración, junto al porcentaje de ITBIS, **Permitir apagar el ITBIS por
factura** habilita el botón del carrito. La casilla empieza desactivada.
Al apagar el botón, toda esa factura queda con ITBIS en cero, incluidos los
cargos adicionales. Los precios finales, descuentos y el total se conservan:
un artículo de RD$1,180 sigue en RD$1,180. No se modifica el inventario.
Al encenderlo se recupera el tratamiento original de cada línea, respetando
los artículos exentos. Una nueva factura empieza con el cálculo normal.

La elección se conserva al recuperar el carrito, guardar un borrador y enviar
una orden a caja. En la venta se guarda `sales.tax_disabled` y el desglose de
cada artículo y cargo; los documentos emitidos conservan sus importes aunque
luego se desactive la casilla. El repositorio valida que la opción esté
habilitada antes de admitir una nueva factura sin ITBIS por este mecanismo.

## Facturas reajustadas y crédito

- Una factura corregida conserva en Ventas toda la trazabilidad: motivo,
  documentos compensatorios, fechas y referencias relacionadas. Esa información
  es interna y no se imprime ni se muestra como observación en la copia del
  cliente.
- La reimpresión conserva el tipo de pago y el NCF originales. Por eso, una
  factura que nació a crédito no cambia a “varios” ni aparece como pagada solo
  por haber sido reajustada.
- Toda plantilla de factura a crédito incluye dos espacios de firma:
  **Entregado por**, con el nombre del usuario que atendió la venta, y
  **Recibido por**, con el nombre del cliente.
- Cuando un cliente registrado todavía no tiene límite de crédito, Velo puede
  asignarle al confirmar la venta un límite igual a su balance existente más el
  nuevo monto financiado. Para cajeros esta asignación está limitada por
  `pos_cashier_auto_credit_limit_amount`; al excederla se requiere una clave de
  administrador o superadministrador. Esos dos roles no tienen la restricción.

## Continuidad de tickets del POS

- Los tickets abiertos se guardan automáticamente por usuario en la terminal y
  se reconstruyen después de cerrar inesperadamente o perder energía.
- La recuperación conserva artículos, cantidades, precios de la venta, cliente,
  descuento, cargos, tipo de documento y pestaña activa.
- No se recuperan órdenes ya enviadas a caja ni estados de una operación en
  curso. Tampoco se guardan claves, tokens o autorizaciones temporales: cualquier
  excepción de descuento, precio o crédito debe autorizarse nuevamente.
- El respaldo local expira a los 30 días, admite hasta 20 tickets y no altera la
  base comercial hasta que el usuario confirme el documento.

## Modificar una cotización o un conduce en el POS

- **Cotización**: el botón *Modificar en POS* (detalle o lista de Ventas) la
  abre como cotización. Se pueden cambiar artículos, cantidades, precios,
  descuento y cargos adicionales. Al guardar, `salesRepo.create` recibe
  `payment.editQuoteId` y reescribe la misma fila: conserva id, número COT,
  creador y fecha de creación, no consume otro número y audita
  `cotizacion_modificada`. No revisa existencias porque no es una venta.
- **Conduce**: *Modificar en POS* solo en **borrador** o **preparado**. Después
  de despachar refleja mercancía que salió y se corrige anulándolo y creando
  otro. Guarda con `conduce:update` sobre el mismo número y conserva chofer,
  placa y dirección de entrega, que el POS no muestra.
- **Facturar un conduce**: cada cargo del conduce viaja con
  `source_conduce_charge_id`. El servidor toma su importe de la base, suma los
  cargos agregados en el POS y marca facturados solo los cargos del conduce que
  iban en la factura. Un cargo quitado del carrito queda pendiente en el conduce.

## PDF por WhatsApp

Facturas, cotizaciones y conduces generan el PDF desde la misma plantilla usada
para imprimir. El sistema abre el chat y muestra el PDF temporal en su carpeta
para adjuntarlo. WhatsApp Web/Desktop no ofrece una URL segura para adjuntar un
archivo local automáticamente; automatizar el envío completo requiere integrar
WhatsApp Business Cloud API y sus credenciales.

## Reglas de implementación

- Usar `facturaLabel()` para la etiqueta visible de ventas, cotizaciones y notas.
- Usar `reciboLabel()` para abonos.
- No construir números con `sale.id`, `payment.id` o `padStart()` en módulos de UI.
- No incluir `cotizacion` en consultas financieras o de rentabilidad.
- Toda impresión de reportes debe pasar por `printHTML()` o `_openPrintWindow()`.
- Reportes → Financiero muestra en pantalla las 1,000 facturas más recientes.
  **Excel** y **Guardar PDF** vuelven a consultar con `fullDetail: true` y los
  mismos filtros, y llevan todas las facturas del período (hasta 50,000). Si
  el documento no lleva todas, lo dice debajo de «Facturas del segmento».
  Cada factura lleva el tipo de comprobante («B01 · Crédito Fiscal», «Sin
  comprobante», etc., según el prefijo del NCF) y el NCF en columnas propias.

## Facturación electrónica en Desktop (E31, E32, E44, E45 y notas E33/E34)

Velo reserva el e-NCF al confirmar el cobro y guarda el documento fiscal que se
enviará a MSeller. Si el rango está vencido o agotado, o los importes del
comprobante no cuadran, la operación de cobro se revierte.

### Activación por negocio

1. Para el piloto, abre una base desechable con artículos y compradores de
   prueba. En MSeller prepara la cuenta, su certificado digital y una API Key
   de `TesteCF`. En producción se requieren la autorización de emisor
   electrónico de la DGII y las secuencias autorizadas para el mismo RNC.
2. Con los comprobantes fiscales activos, un administrador abre **Configuración
   → Facturación Electrónica (e-CF)**. Completa los datos del emisor en
   Configuración del negocio y guarda la cuenta, el ambiente y el tipo de
   ingresos. **Probar conexión guardada** verifica la conexión y la clave API.
   El resultado de cada botón aparece como aviso y al pie de la tarjeta. En una
   terminal conectada a un Servidor, la configuración vive en el Servidor: si
   este tiene una versión anterior a 1.65.0, la tarjeta lo avisa y no permite
   guardar (el guardado viejo borraba la contraseña si el campo iba vacío).
   Actualiza primero el Servidor.
3. Registra los e-NCF inicial y final y el vencimiento del rango. Usa el primer
   número que esté disponible. Si más de un sistema emite para el mismo RNC,
   asigna rangos sin solapamiento entre sistemas.
4. Activa **Habilitar cobro con e-CF (E31, E32, E44 y E45)**. Selecciona el comprobante al
   cobrar. En **Ventas**, abre la factura y pulsa **Enviar e-CF**. Tras el
   envío, **Consultar e-CF** recupera el estado del mismo número.
5. Cuando el documento se acepte, abre la vista previa de impresión y verifica
   el QR, el código de seguridad y la fecha de firma. Las copias del ambiente
   de prueba llevan el aviso de que carecen de valor fiscal. Si falta el
   timbre, consulta el PDF del proveedor.

### Envío pendiente y reversa

- **Por confirmar** indica que Velo inició un envío y aún desconoce el
  resultado. Consulta el mismo e-NCF en Velo y, si sigue sin aparecer,
  concílialo con MSeller. Velo conserva la reserva durante la conciliación.
  Si MSeller rechaza las credenciales con HTTP 401 o 403, corrígelas y vuelve
  a enviar el mismo e-NCF.
- Una nota electrónica que quedó **Reservado** (sin conexión o rechazo de
  credenciales) se reenvía desde el detalle de la factura con **Enviar nota**;
  usa el mismo e-NCF. Las que quedaron enviadas sin respuesta final se consultan
  con **Consultar nota**.
- Para pausar, desmarca **Habilitar cobro con E31 y E32**. Conserva la base y
  el historial de secuencias. Antes de volver a una versión anterior, concilia
  todos los documentos electrónicos pendientes y resguarda la base actual.
- Los E31/E32 de este flujo quedan fuera del reporte local 607/608. La
  aceptación en producción registra la fecha fiscal y conserva el resultado
  electrónico en el historial.

### Representación impresa (DGII 18.2)

Solo se imprime un comprobante **aceptado**. Lleva arriba a la derecha el tipo en palabras, el
e-NCF y la fecha de vencimiento de la secuencia (no en consumo ni en nota de crédito); en las
notas, el e-NCF modificado, su fecha y el código de modificación en palabras. El emisor muestra
dirección, **municipio y provincia** (Configuración → Datos del negocio) y teléfono. Cada línea
exenta lleva una «E», y abajo a la izquierda van el QR, el código de seguridad y la fecha de
firma. Las facturas, notas de crédito (devolución o nota de crédito) y notas de débito usan el
mismo formato que Cloud. Un comprobante no aceptado se imprime como copia interna sin valor fiscal.

### Tipos y orden del documento

- Comprobantes de venta: **E31**, **E32**, **E44** (régimen especial: sin ITBIS, el
  comprador puede ir sin RNC) y **E45** (gubernamental: exige RNC y nombre de la
  institución). **E33** y **E34** son notas y llevan su propio rango; no se eligen al cobrar.
- Los elementos del documento salen en el orden del XSD de la DGII (`dgiiOrdered`), el mismo que usa Cloud.

### Notas E34 al anular, devolver o acreditar

- Solo se emiten sobre un e-CF **aceptado**. La operación local (inventario, caja, saldo,
  contabilidad) se completa primero; la nota E34 se **reserva** en la misma operación y se
  envía enseguida desde la pantalla. Si no hay conexión o MSeller falla, la anulación o la
  devolución queda hecha y la nota queda **Reservado** para enviarla después.
- **Anular** una factura con e-CF aceptado emite E34 código 1 por el saldo de la factura.
  **Devolver** y la **nota de crédito monetaria** emiten E34 código 3 por el monto.
  El ITBIS se reparte proporcional al de la factura; pasados 30 días la E34 no rebaja ITBIS
  y lleva `IndicadorNotaCredito = 1`.
- Una factura **sin enviar** o **rechazada** se anula sin nota (la DGII nunca la aceptó) y su
  número queda sin usar: tu contador decide si lo anula en la DGII (ANECF, fuera de Velo).
  Una enviada **sin respuesta final** se consulta antes de anularla. No se devuelve sobre un
  e-CF que aún no está aceptado.
- El documento local de la devolución lleva el e-NCF de la nota. Las notas se registran en
  la tabla `ecf_notes` (aditiva; una nota por origen) y quedan fuera del 607/608 local.
- La **nota de débito** sobre un e-CF aceptado es una **E33** (código 3). Se valida antes de
  cobrar nada (e-CF aceptado, que no supere el total de la factura y que haya un rango E33
  vigente), así una regla fiscal no deja una nota de débito cobrada sin comprobante. El neto y
  el ITBIS de la nota son los del documento local; no lleva B03. Se envía y se reenvía igual
  que la E34.

[Requisitos de la DGII](https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Paginas/documentacionSobreE-CF.aspx)
· [Formato y validación de MSeller](https://docs.ecf.mseller.app/docs/integration/documents)
· [Representación impresa](https://docs.ecf.mseller.app/docs/integration/representacion-impresa)
