# Historial de versiones

## 1.68.1

- El selector de entrada consulta el negocio activo tras reiniciar.

## 1.68.0

- Inventario TECH ordenado en 8 áreas: Resumen, Dispositivos, Accesorios e insumos,
  Servicios, Movimientos, Reposición, Auditoría e Inteligencia. VELO POS no cambia.
- Inventario por sucursal: apertura guiada con respaldo previo y confirmación escrita
  (ACTIVAR). Ventas, taller, compras, correcciones, conteos y traslados descuentan de
  la sucursal de la terminal; una terminal sin sucursal no vende hasta que se asigne.
- Ficha completa de cada equipo con IMEI: historial, ciclo de vida (13 estados) y
  cambios manuales con motivo. El estado de venta de siempre sigue mandando.
- Nuevo permiso «Ver costos»: sin él, costos, márgenes y beneficios aparecen ocultos
  en Inventario (listas, ficha del equipo, inteligencia, recomendaciones, movimientos
  y exportación). El administrador siempre los ve. Reportes, Compras, Ventas y
  Contabilidad todavía muestran costos; se cubrirán en una próxima versión.
- Con inventario por sucursal, un producto nuevo con existencia inicial la registra
  como entrada en la sucursal de la terminal.
- Inteligencia de inventario: capital invertido, valor comercial, beneficio potencial,
  antigüedad, rotación, cobertura y ventas bajo costo. Los cálculos usan datos reales
  y no cambian precios ni existencias por sí solos.
- Recomendaciones y reposición: alertas con prioridad que se pueden resolver, posponer
  o descartar; la reposición solo sugiere lo que tuvo ventas y crea la orden de compra
  por el flujo de Compras de siempre.
- Tabla de equipos con búsqueda sin acentos (incluye IMEI), filtros, orden, vistas
  guardadas por usuario, cambio de estado en lote y exportación a Excel.
- Reservas de equipos por cliente con vencimiento: solo se venden a quien los reservó.
- Etiquetas con código QR interno por equipo, e importación de equipos desde Excel o
  CSV con vista previa; si una fila falla, no se guarda nada.
- Registro avanzado: segundo IMEI y atributos opcionales, sin duplicados entre IMEI,
  serial y segundo IMEI.

## 1.66.6

- Licencias: Desktop verifica con una llave de licencias nueva. Las licencias que ya
  se entregaron siguen valiendo; una que no fue emitida por el proveedor recibe 30
  días de aviso y luego se bloquea.
- La licencia se renueva sola mientras el plan del negocio esté al día. Una vez al
  día el equipo envía su versión, su modo y cuántas facturas electrónicas emitió en
  el mes; nunca clientes, montos ni facturas.
- Configuración → «Licencia en línea» (Administrador): muestra la última conexión de
  este equipo y tiene el botón «Conectar ahora». Si no hubo internet, el equipo lo
  intenta de nuevo cada hora, al abrir el programa y al despertar la PC.
- Facturación electrónica (e-CF): el rango real de la DGII se puede registrar aunque
  cruce el que se usó en las pruebas (TesteCF); los números ya usados se saltan y la
  pantalla dice cuántos. Un rango se puede desactivar sin borrarlo.
- Al cobrar con E31 o E32 y el e-CF todavía pendiente, el ticket y el PDF por
  WhatsApp salen con la leyenda «Copia interna · Sin valor fiscal», igual que la
  reimpresión desde Ventas.

## 1.66.5

- Reportes → Financiero: en el Excel y el PDF, «Facturas del segmento» muestra
  con qué comprobante se emitió cada factura. Dos columnas nuevas después de
  Documento: el tipo (B01 · Crédito Fiscal, B02 · Consumo, E31, E32… o «Sin
  comprobante»), para filtrar en Excel, y el NCF completo.

## 1.66.4

- Reportes → Financiero: el Excel y el PDF llevan todas las facturas del período
  elegido. Antes salían solo las 1,000 más recientes (un período desde 2022
  llegaba desde 2024), aunque los totales sí estaban completos. La pantalla sigue
  mostrando las 1,000 más recientes para no ponerse lenta.
- Configuración → Facturación Electrónica (e-CF): «Guardar configuración» ya no
  queda sin acción y el resultado se muestra como aviso. En una terminal
  conectada a un Servidor con una versión anterior a 1.65.0, la tarjeta avisa que
  hay que actualizar el Servidor y no deja guardar, para no borrar credenciales.

## 1.66.3

- En la PC Servidor, «Pasar a VELO Cloud» trabaja con la base del servicio Velo POS
  Server, que es la del negocio. Antes la consola usaba su propia base local, que en
  una PC Servidor puede estar atrasada, y el ensayo enviaba datos viejos. Al hacer el
  corte desde el Servidor quedan en consulta todas las terminales.

## 1.66.2

- En «Pasar a VELO Cloud», al terminar el ensayo Desktop muestra qué configuración
  será la de VELO Cloud y qué información quedará solo como historial. Al escribir
  CORTE se acepta esa revisión, y el corte la confirma en VELO Cloud. Antes el
  corte de un negocio real se detenía al final y Desktop se descongelaba.
- Si la copia trae datos que VELO Cloud todavía no convierte, el ensayo se detiene
  y los nombra, en lugar de descubrirlo durante el corte.
- Los avisos del ensayo y del corte muestran también el campo que hay que revisar.

## 1.66.1

- En pantallas pequeñas con tema claro, los títulos de Gastos, Sucursales,
  Vehículos y Envíos vuelven a verse; antes salían blancos sobre fondo blanco.
- En el Punto de Venta en pantalla pequeña, los botones de las facturas abiertas
  y el de agregar factura son más grandes para tocarlos con el dedo, y «Ver
  carrito» muestra un ícono de lista en lugar del de impresora.

## 1.66.0

- Velo POS y Velo Tech POS se acomodan a pantallas pequeñas. Cuando la ventana
  es estrecha, como la de un teléfono o una tableta en vertical, cada módulo
  muestra una barra inferior con Inicio, Inventario, Vender, Clientes y Más;
  las listas se ven como tarjetas y los botones son más grandes para tocarlos
  con el dedo. En una pantalla normal todo se ve igual que antes.
- En Velo Tech POS, el administrador ya puede entrar a Servicio técnico. Antes
  el menú lo mostraba, pero al tocarlo volvía al inicio.
- En Conduces, la ventana de Reportes ya no muestra un espacio en blanco grande
  encima del reporte.

## 1.65.4

- En Caja, el administrador puede hacer un «Recibo de egreso» al pagar un gasto
  con el efectivo de la caja. Queda registrado en Gastos, baja lo esperado en el
  cuadre y se imprime para firmar. Desde Caja también se reimprime, se anula y
  se consulta el historial de egresos por fechas.
- Todo pago de un gasto, desde Caja o desde Gastos, se imprime como Recibo de
  egreso: en carta, carta compacta o rollo de 80 mm, según se elija en el
  Centro de impresión. El formato anterior sigue disponible.
- Al anular un gasto pagado una parte en efectivo y otra por banco, a la caja
  vuelve solo el efectivo. El número del recibo queda anulado.
- Varios botones vuelven a mostrar su ícono: Anular en Ventas, Clientes y Caja;
  imprimir en Compras y Servicio técnico; Mostrar PDF; Crear respaldo;
  Portal / QR y Continuar.

## 1.65.3

- En computadoras con Windows, «Corte final a Cloud» ya puede congelar Desktop.
  Antes se detenía con un error de permisos al guardar la marca del corte, sin
  perder datos.

## 1.65.2

- Desde «Pasar a VELO Cloud» puedes solicitar la habilitación de la migración
  y consultar si el Control Center ya la aprobó.

## 1.65.1

- El display distingue hojas y rollos, se actualiza al cambiar de impresora
  y reserva el espacio del folio del reporte antes de confirmar.

- El 607 y el 608 usan la fecha fiscal de República Dominicana y descartan
  consultas de filtros anteriores. El total anulado del 608 coincide con su
  vista impresa.
- Las copias en lote verifican el comprobante fiscal y conservan los estilos
  y el autoajuste de cada factura.
- La vista previa confirma cada trabajo una vez. En cada terminal se conserva
  la impresora asignada y se genera localmente la vista previa PDF.

## 1.65.0

- Velo POS Desktop permite reservar y enviar comprobantes E31 y E32 por MSeller.
- En Ventas se puede consultar el estado del e-NCF. La copia del comprobante
  aceptado incluye el QR, el código de seguridad y la fecha de firma.
- La emisión se habilita desde Configuración por negocio, con sus credenciales y
  rangos autorizados. El ambiente de prueba marca sus impresiones sin valor fiscal.

## 1.62.1 — 2026-11-05

- Configuración permite habilitar el botón de ITBIS por factura. Apagarlo deja
  artículos y cargos con impuesto cero, conservando precios y total. Una nueva
  factura inicia con el cálculo normal; borradores y despacho conservan la elección.
- TECH guarda el modelo y su primer IMEI/serial en una transacción: un duplicado
  no deja un modelo incompleto. Crear solo el modelo requiere una elección explícita.
- La existencia de equipos serializados sale de los IMEI disponibles también en
  el campo stock del catálogo. Un contador histórico no inventa equipos vendibles.
- Registrar un lote activa el control por IMEI dentro de la misma transacción;
  un lote rechazado no cambia el tratamiento del producto.

## 1.52.1 — 2026-09-23

### Anular una factura abierta desde la cuenta del cliente

- Al abrir una factura desde el estado de cuenta del cliente —o desde el
  buscador global— y pulsar **Anular**, VELO respondía *"Documento no
  encontrado"* y no dejaba seguir. Buscaba la factura en la lista de Ventas, que
  solo tiene el período que está en pantalla, así que una factura de 2021 nunca
  aparecía. Ahora la busca por su número en la base de datos.
- El mismo tropiezo afectaba al botón "Eliminar cotización".
- Comprobado con una factura importada de 2021 con 7 abonos por RD$144,000: el
  modal de anulación abre y reconoce los abonos.
- No venía de la 1.52.0: el botón se comportaba así desde junio. Se notó ahora
  porque antes una factura con abonos no se podía anular de ninguna forma.

## 1.52.0 — 2026-09-23

Las tres mejoras que quedaron pendientes en 1.51.0, más correcciones de
reportes fiscales, captura de descuentos y estabilidad financiera.

### Anular facturas con abonos sin perder el destino del dinero

- Al anular una factura con abonos, VELO pregunta si se aplicarán a otra factura
  pendiente, quedarán anotados a favor del cliente o se anularán junto con la
  factura.
- Caja, cuenta del cliente, contabilidad, inventario y auditoría se actualizan en
  una sola operación idempotente. Un reintento no duplica movimientos.
- Los turnos cerrados permanecen intactos: el contramovimiento se registra en la
  caja actual. Los abonos históricos no inventan salidas de efectivo.

### Buscador global correcto y rápido

- Encuentra facturas por número con o sin ceros, NCF, nombre con Ñ o tildes y
  fragmentos del cliente.
- Solo ejecuta la última consulta mientras se escribe y responde después de una
  pausa de 50 ms.

### Oferta sin cobrar el regalo dos veces

- El artículo marcado aparece en RD$0 y con la etiqueta **OFERTA** en el carrito
  y la factura.
- Los demás artículos conservan exactamente su precio de lista. El total suma
  solo las líneas cobradas: el regalo sale gratis de verdad.
- VELO conserva por línea el precio regular del regalo y qué artículos incluyen
  ese valor, sin alterar el inventario: el regalo también sale de existencia.
- En el ticket térmico la marca va junto al precio, porque el nombre se recorta
  al ancho del rollo y se comía la palabra.
- Si después se devuelve mercancía, la devolución usa el importe registrado en
  cada línea: el regalo devuelve RD$0 y el artículo cobrado devuelve lo suyo.
- El ITBIS y el asiento contable se calculan sobre el importe realmente cobrado.

### Reportes fiscales y operación diaria

- Los reportes 607/608 filtran por la fecha correcta, muestran ITBIS e incluyen
  comprobantes históricos que solo estaban registrados en la factura.
- Descargar o imprimir todas las facturas con comprobante respeta exactamente el
  período seleccionado.
- Los descuentos aceptan punto, coma y separadores de miles en terminales con
  distintas configuraciones regionales.
- La anulación general de ventas, devoluciones, abonos y recibos de ingreso queda
  cubierta por pruebas de caja, bancos, contabilidad, NCF e inventario.

## 1.51.0 — 2026-09-22

Nueve de las doce mejoras pedidas. Las tres que faltan quedaron anotadas en
[Mejoras pendientes](docs/mejoras-pendientes.md).

### Ventas: el comprobante, el ITBIS y si está pagada, sin abrir la factura

- La lista muestra el número del comprobante junto a la etiqueta NCF. Antes
  decía solo "NCF" y había que abrir la factura para leer el B0200000407.
- Columna **Estado**: PAGADA o PENDIENTE, con la misma regla del detalle de la
  factura (una venta a crédito con abonos parciales sigue PENDIENTE).
- El resumen que se exporta o imprime suma comprobante, ITBIS y estado; antes
  llevaba solo número, fecha, cliente, método y total.
- Período **Personalizado** con desde y hasta. La consulta valida las fechas,
  las ordena si se escriben al revés y descarta lo que no sea una fecha.

### Comprobantes fiscales: fuera de Configuración y en lote

- Los reportes 607 y 608 pasaron a **Reportes → Comprobantes fiscales**. La
  asistente los usa con su propio usuario; antes vivían dentro de
  Configuración, solo para administrador. Configuración indica dónde quedaron.
- Botón nuevo: **un solo PDF con todas las facturas con comprobante** del
  período, una por página, con la misma plantilla con la que se imprime una
  factura suelta. También se pueden mandar todas a la impresora de una vez. Cien
  facturas al mes ya no se guardan una por una.

### Punto de venta

- **Cobrar** se habilita con artículos **o** cargos adicionales: un taller puede
  cobrar solo mano de obra y una tienda solo un flete. Antes exigía al menos un
  producto, tanto en pantalla como al guardar.
- Al elegir el tipo de comprobante en el cobro se ve el número que se va a
  emitir (B0200000402) y la próxima factura (00002388).

### Caja y módulos

- En el recibo de ingreso, **Recibido de** sugiere los clientes registrados
  mientras se escribe: al elegir uno se llenan nombre y documento y el recibo
  queda enlazado a ese cliente. Quien no esté registrado se escribe igual que
  antes y se guarda sin enlace.
- **Preventa y Despacho** se enciende y se apaga desde Configuración, sin pedir
  al superadministrador. Apagado, desaparecen el módulo del menú y el botón
  "Enviar a caja" del punto de venta.

## 1.50.2 — 2026-09-21

### Impresión sin cortes ni hojas de más

- El ticket térmico ya no se corta del lado izquierdo. Un rollo de 80 mm solo
  imprime unos 72 mm centrados, y el ticket empezaba a 2 mm del borde. Ahora va
  centrado en el papel, con el mismo resultado en las plantillas de 80, 72 y
  58 mm.
- Las líneas de guiones del ticket clásico ya no se salen por la derecha.
- El margen que se configura en cada plantilla térmica ahora sí funciona:
  estrecha el ticket en vez de empujarlo fuera del papel.
- En las facturas Carta (Moderna, Formal y NCF), el QR de VELO POS pasa al
  espacio libre junto a los totales. Ya no agrega altura, así que una factura
  corta vuelve a salir en una sola hoja.
- En la factura Formal, un total grande ya no se corta dentro de su recuadro.

## 1.50.1 — 2026-09-19

### Entrar eligiendo quién eres

- Supervisor ya no obliga a escribir el correo completo: muestra la lista de
  administradores registrados del negocio y solo pides la contraseña, igual que
  Cajero.
- Quien no aparezca en la lista —el superadministrador, soporte— elige "Otro
  correo…" y escribe el suyo, con un enlace para volver a la lista.
- El desplegable de Cajero mostraba un correo de ejemplo cuando la aplicación
  acababa de abrirse, porque se pintaba antes de que cargaran los usuarios.
  Ahora espera la lista real del negocio y el cajero puede entrar de una vez.
- La lista que llega tarde nunca borra el correo que ya estabas escribiendo.

## 1.50.0 — 2026-09-19

### Texto íntegro entre el servidor y las terminales

- La Ñ y las tildes ya no se dañan al viajar entre el servidor y las terminales.
  La red entrega los datos en pedazos. Cuando un corte caía justo en una Ñ, esa
  letra llegaba como "��". Así falló la migración ALL IN ONE en un servidor
  Windows: "Factura 211802: customer_name cambia entre líneas del CSV".
- Afectaba a los mensajes grandes en los dos sentidos. La terminal podía mostrar
  un nombre dañado, y el servidor podía recibir un nombre dañado y guardarlo.
- Una operación larga —migración, backup cifrado, recuperación NCF— ya no se
  da por fallida a los 12 s mientras el servidor sigue trabajando.
- Hay que actualizar el Servidor y también las terminales.

### Cargos adicionales como una línea más

- Un cargo adicional —envío, instalación, transporte, mano de obra— aparece en
  el carrito y en la factura como una línea más, igual que un artículo, sin
  cantidad ni precio editable porque no es inventario.
- El monto que se escribe es exactamente lo que se suma al total.
- El desglose vuelve a cuadrar: Subtotal + ITBIS = Total. Antes el cargo solo
  se sumaba al total y la factura mostraba, por ejemplo, 100 + 18 = 618.
- Configuración incorpora la regla "Los cargos adicionales llevan ITBIS". La
  decide el dueño con su contador; el cajero nunca elige. Si está activa, el
  monto escrito ya incluye el ITBIS del porcentaje del negocio, como el precio
  de un producto. Arranca apagada: ningún negocio cambia al actualizar.
- Contabilidad registra los cargos en la nueva cuenta 4105 Ingresos por
  Servicios y Fletes, separados de Ventas de Mercancía.
- Las facturas ya emitidas no cambian: se reimprimen exactamente como se
  entregaron, con su fila de cargos aparte.
- La interfaz dice "Cargos adicionales" en todos los puntos.

### Pantallas de 1366×768

Medido en la aplicación real con los datos de un negocio, en 1366×689 px (lo
que queda útil en 1366×768 con la barra de Windows 11). No se oculta ningún
dato ni indicador.

- El botón Confirmar del cobro queda siempre a la vista: el pie de los
  formularios se fija al borde y el contenido pasa por detrás. Antes quedaba
  casi 400 px por debajo de la pantalla.
- El POS ya no se pasa 6 px del alto de la ventana, en ninguna pantalla. En
  pantallas bajas el pie de cobro se compacta y la lista del carrito gana 65 px.
- La barra superior se compacta por pasos solo cuando no cabe: primero el
  reloj sin segundos y los indicadores más ajustados, luego compra y venta
  apiladas. La tasa del dólar y los combustibles nunca se ocultan, y el
  título ya no choca con el reloj.
- Los encabezados de los módulos son más bajos en pantallas de poca altura:
  Inventario, que no mostraba ningún producto completo, muestra el primero.
- Las tablas reducen su relleno lateral a 1440 px de ancho o menos. Inventario
  y Clientes caben sin desplazarse hacia los lados.
- En Inventario y en las secuencias NCF, la columna de acciones queda fija a
  la derecha si una página trae montos muy largos: los botones siempre se ven.
- En Clientes, Representantes y Sucursales de una empresa bajan a una segunda
  línea en vez de ensanchar la tabla para todos los clientes.
- Las 16 pestañas de Contabilidad bajan a una segunda fila en vez de quedar
  fuera de la vista.

### Identidad exacta de terminales

- El ID y el nombre escritos al autorizar una terminal conservan exactamente
  sus mayúsculas y minúsculas; el normalizador general ya no los transforma.
- Esto evita que un ID sensible al uso de mayúsculas deje de coincidir con la
  identidad real enviada por la terminal.

### Cobertura de los recorridos completos

- Se añadieron pruebas de extremo a extremo para los cinco recorridos que hasta
  ahora solo podían comprobarse usando la aplicación: el cambio de rol en el
  acceso, el producto recién guardado, el recibo de ingreso en dólares desde su
  creación hasta su reimpresión, la corrección de una factura sin comprobante
  fiscal y el ciclo completo de caja con las fuentes nuevas.
- Entre ellas queda verificado que una caja ya cerrada sigue devolviendo sus
  ventas y abonos, y que tras corregir una factura el efectivo esperado de la
  caja refleja exactamente la diferencia.

### Búsqueda más ágil en todos los buscadores (fase 9)

- Escribir en el buscador del POS o de Inventario volvía a limpiar los mismos
  textos del catálogo con cada tecla, aunque no hubieran cambiado. Ahora el
  resultado ya calculado se recuerda: la misma comparación, sin repetir trabajo.
- Medido con 1,246 productos: de 1.81 ms a 0.35 ms por tecla. Alcanza a los 65
  puntos de búsqueda de la aplicación —POS, Inventario, Ventas, Clientes,
  Compras y Gastos— y al buscador global.
- Los resultados no cambian: una prueba compara el valor recordado contra el
  recalculado sobre tildes, Ñ, vacíos, nulos y números.

### Configuración conserva su posición (fase 8)

- Activar una licencia, guardar o eliminar el logo repintaba Configuración desde
  el principio y devolvía la vista al tope. Ahora conserva la posición.
- El Punto de Venta se mantiene fuera de esa regla a propósito: tras cobrar
  limpia la factura y devuelve el foco al buscador para el siguiente escaneo.

### Cada pantalla con su propia fuente (fase 7)

- Caja leía las ventas y los abonos de su sesión desde las mismas colecciones
  que pagina Ventas: quien las cargara de último decidía lo que Caja mostraba.
  Ahora Caja consulta lo suyo por el identificador de la sesión.
- El resumen de una caja ya cerrada casi nunca encontraba sus ventas en memoria.
  Ahora las consulta y las presenta completas.
- El panel calcula sus indicadores del día con las ventas que él mismo pide, sin
  depender del período que hubiera dejado cargado otra pantalla.
- Con eso, refrescar tras una acción en Ventas pasó de traer 1,000 documentos a
  traer la página visible: el refresco completo bajó de ~90 ms a ~27 ms, y Caja
  resuelve lo suyo en menos de 1 ms.

### Acceso y módulos sin saltos (fase 6)

- Cambiar entre Cajero y Supervisor en la pantalla de acceso reconstruía toda la
  vista: el reloj volvía a 00:00:00, la fecha desaparecía y la tarjeta se movía.
  Ahora solo cambian el botón activo, la etiqueta y el campo de usuario.
- El reloj del acceso pinta su hora real en el mismo cuadro en que aparece, sin
  el parpadeo previo.
- El resto de los módulos —Bancos, Compras, Contabilidad, Vendedores, Comisiones,
  Nómina, Conduces, Configuración, Reportes y Super Admin— también conservan la
  posición del listado y el campo enfocado al repintarse.

### El historial de abonos deja de cargarse entero (fase 5)

- En memoria se sostiene solo una ventana con los abonos más recientes. Caja y
  el detalle de un cliente trabajan siempre dentro de esa ventana.
- La pestaña de Abonos de Ventas, que puede filtrar cualquier fecha, pide el
  historial completo antes de filtrar y lo conserva cargado.
- El arranque de la aplicación también usa la ventana, así que abrir Velo deja
  de depender de cuántos abonos acumule el negocio.

### Cambios en vivo también con una sola terminal (fase 4)

- Hasta ahora, el aviso interno de "estos datos cambiaron" solo existía con
  varias terminales. Con una sola instalación, cada pantalla dependía de que la
  acción acordara repintarla. Ahora el aviso también funciona en modo local.
- El refresco no se duplica: si la propia acción acaba de recargar ese dato, el
  aviso se descarta en lugar de repetir la consulta.
- Un aviso local se atiende en 120 ms en vez de 250, porque no atravesó la red.

### El repintado ya no descoloca la pantalla (fase 3)

- Al confirmar una acción, el módulo se repintaba completo y la vista volvía al
  tope perdiendo el campo enfocado. Ahora Caja, Ventas y Clientes conservan la
  posición del listado, el campo activo y la posición del cursor.
- Navegar entre módulos sigue empezando desde arriba, como corresponde.

### Menos trabajo repetido al refrescar (fase 2)

- Varias acciones seguidas disparaban la misma recarga en paralelo. Ahora una
  consulta ya en vuelo se comparte en lugar de repetirse contra la base.
- Los abonos de todo el historial solo se recargan para las pantallas que los
  muestran —Ventas, Clientes y Caja—. Trabajando en el POS o en Inventario esa
  consulta deja de ejecutarse, y queda pendiente para recuperarse al entrar a
  una pantalla que sí los use.

### Velocidad al cargar clientes y abonos (fase 1)

- Cargar clientes ejecutaba cinco consultas por cada cliente para traer sus
  contactos, sucursales y teléfonos. Ahora se agrupan en tres consultas fijas:
  de 56.5 ms a 3.9 ms en una base con 317 clientes.
- Las aplicaciones de abonos ya no se resuelven fila por fila en el estado de
  cuenta del cliente, el cierre de caja ni el historial por rango.
- La comprobación de existencia de tablas deja de consultar el catálogo de
  SQLite en cada llamada. Solo se recuerda el resultado positivo, de modo que
  una tabla creada por una migración posterior se sigue detectando.

### Velocidad al cargar abonos

- Cargar el historial de abonos ejecutaba una consulta por cada abono, así que
  el tiempo crecía con el historial y congelaba el resto de la aplicación
  mientras duraba. Ahora se resuelven todos en una sola consulta agrupada.
- En una base con 2,710 abonos el tiempo pasó de 269 ms a 53 ms, y deja de
  crecer al mismo ritmo. Afecta a Clientes, Caja y Ventas.

### Producto nuevo visible al instante

- Al guardar un producto, Inventario salta a la página donde quedó y lo resalta
  unos segundos. Antes se perdía entre las páginas del listado, ordenado por
  nombre, y había que buscarlo o cambiar de pantalla.
- Si los filtros activos lo dejarían fuera de la vista, se limpian en lugar de
  esconder el registro recién creado.
- Las cifras de la cabecera —productos, valor de costo, bajo mínimo y sin
  stock— se actualizan en el momento, sin salir y volver al módulo.

### Recibos de ingreso en dólares

- Un recibo de ingreso puede recibirse en dólares. La tasa se propone desde la
  del día que muestra la barra superior y queda editable para registrar la
  realmente acordada.
- El recibo guarda las tres cifras: los dólares que entregó el cliente, la tasa
  aplicada y el equivalente en pesos. Caja, Bancos y Contabilidad siguen
  operando sobre el equivalente en pesos.
- El documento impreso muestra el monto en dólares, el número de la tasa y el
  equivalente en pesos. Nunca indica si la tasa fue ajustada.

### Modificar un recibo de ingreso

- Un recibo de ingreso se puede corregir conservando su número: persona,
  documento, concepto, tipo, monto, método, cuenta, referencia y notas.
- Solo se mueve la diferencia real: subir o bajar el monto ajusta la caja por
  esa diferencia, y cambiar de efectivo a banco retira el efectivo y deposita
  en la cuenta elegida. El asiento contable se reversa y se regenera con la
  clasificación correcta.
- Exige motivo, queda en auditoría con el antes y el después, y está reservado
  a administradores. Un recibo anulado ya no se modifica.

### Historial de recibos de ingreso

- Caja incorpora un historial propio de recibos de ingreso que ya no depende de
  la sesión abierta: filtra por fechas, busca por recibo, persona, concepto o
  referencia, y muestra los anulados marcados como tales.
- Desde ahí se puede ver el detalle completo de un recibo, reimprimirlo y
  anularlo, incluso si la caja que lo emitió ya cerró.

### Plantilla del recibo de ingreso

- El Centro de impresión ya permite elegir el formato del recibo de ingreso:
  carta, carta compacta o térmico de 80 mm, con logo, datos del negocio, notas
  y firmas opcionales, y vista previa con datos de ejemplo.
- Se corrigió la causa de fondo: al guardar las rutas, la configuración de los
  recibos de ingreso y de nómina se descartaba en silencio, junto con sus
  opciones. Ahora se conserva.

### Corregir una factura modifica esa misma factura

- Una factura sin comprobante fiscal ya no genera otra factura ni un recibo al
  corregirla: cantidades, precios y total se actualizan sobre el documento
  original y su número no cambia.
- El inventario sigue la corrección: lo que se agrega se descuenta del stock y
  lo que se retira vuelve a él.
- La diferencia se liquida donde corresponde. En una venta a crédito ajusta el
  saldo del cliente; en una venta cobrada entra o sale por la caja abierta y,
  si el cobro fue a una cuenta bancaria, también en esa cuenta.
- Si la caja del día original ya cerró, la diferencia se mueve en la caja
  abierta y se exige permiso de administrador; devolver dinero exige el permiso
  de reembolso.
- Una factura con NCF o e-CF conserva el flujo anterior de nota de crédito y
  documento relacionado: la DGII no permite alterar un comprobante emitido.

### Ajuste neto claro en facturas corregidas

- El detalle y el resumen imprimible de una factura corregida presentan ahora
  el total anterior, un único ajuste neto y el total vigente.
- Los aumentos y créditos técnicos acumulados dejan de mostrarse al cliente
  como cifras sueltas: quedan reservados para Auditoría.

## 1.49.4 — 2026-09-15

### Resultado claro al corregir créditos pendientes

- Al reducir cantidades o precios, el resumen indica cuánto disminuye el saldo
  pendiente; al aumentarlos, indica cuánto aumenta.
- La corrección directa deja de hablar de reembolso o productos agregados cuando
  únicamente se está ajustando el valor de la misma factura a crédito.
- Un cajero con el módulo Clientes permitido puede administrar los datos del
  cliente, sus representantes, sucursales y límite de crédito. La eliminación
  completa de clientes continúa reservada al administrador.
- La clave especial para cambiar precios admite mayúsculas y minúsculas tanto
  al configurarla como al autorizarla en el POS, y distingue entre ambas.
- Las correcciones compensatorias creadas por versiones anteriores se reconocen
  en cualquier negocio por sus vínculos internos: la cuenta del cliente muestra
  una sola factura con artículos, total y saldo vigentes, mientras sus notas y
  aumentos quedan exclusivamente en Auditoría.
- Una modificación exclusiva del precio también genera correctamente su respaldo
  cuando la factura tiene NCF o efectos comprometidos, tanto al reducir como al
  aumentar, y se presenta al cliente como una sola operación al precio final.

## 1.49.3 — 2026-09-15

### Botón de corrección de facturas

- «Revisar y aplicar» vuelve a habilitarse inmediatamente al cambiar una
  cantidad o precio en la corrección de una factura.
- La confirmación conserva exactamente el precio revisado, incluido RD$0.00,
  sin sustituirlo silenciosamente por el precio anterior.
- Se agregó una prueba de interfaz para evitar que un error durante el recálculo
  deje el botón deshabilitado ante un cambio válido.

## 1.49.2 — 2026-09-15

### Correcciones de crédito y rendimiento

- Las facturas a crédito pendientes, sin abonos ni comprobante fiscal, permiten
  corregir cantidades, productos y precios sobre el mismo documento, ajustando
  inventario y cuenta por cobrar sin crear devoluciones ni refacturaciones.
- Las operaciones con cobros, NCF/e-CF u otros efectos comprometidos conservan
  el flujo compensatorio y toda su trazabilidad.
- Ventas pagina el historial antes de calcular sus resúmenes y Devoluciones usa
  una consulta independiente; ambas pantallas permanecen rápidas con miles de
  documentos.
- Se añadió protección contra respuestas obsoletas y doble confirmación, además
  de pruebas de regresión para balances, inventario, contabilidad y rendimiento.

## 1.48.2 — 2026-09-07

### Impresión de abonos desde terminales conectadas

- La impresión permanece en la impresora de la terminal, mientras la existencia,
  vigencia y autorización del abono se validan contra el negocio central.
- Se elimina el falso mensaje «El abono ya no existe» que aparecía después de
  registrar correctamente un pago desde la consola o una terminal del Servidor.
- Los abonos anulados y los usuarios inactivos continúan bloqueados antes de
  enviar el documento a la impresora.

## 1.48.1 — 2026-09-07

### Estabilidad de cobros en Servidor Windows

- SQLite mantiene en memoria sus estructuras temporales para que los servicios
  ejecutados como Sistema local puedan registrar abonos aunque Windows no exponga
  una carpeta temporal utilizable.
- El cálculo de facturas pendientes utiliza un índice específico por cliente,
  tipo, estado y fecha para reducir trabajo temporal durante la distribución.
- El diagnóstico comprueba que la base real no solo pueda leerse, sino también
  abrir una escritura reversible sin alterar los datos del negocio.
- Los fallos de abonos registran la etapa, el código SQLite, el negocio y la ruta
  activa para facilitar una recuperación segura sin reintentos ambiguos.

## 1.48.0 — 2026-08-27

### Taller profesional de VELO TECH POS

- La recepción admite clientes registrados o personas ocasionales sin agregarlas
  permanentemente al directorio, conservando identidad, contacto y firma en la
  orden concreta.
- El documento de recepción ocupa una hoja A4 completa y muestra con casillas
  marcadas la condición física, los accesorios, las pruebas y autorizaciones
  aceptadas por el cliente.
- Las pruebas de entrada y control de calidad se adaptan a fallas de señal,
  carga, pantalla, batería, audio, cámaras, conectividad, líquido y equipos que
  no encienden.
- Los anticipos generan recibo, pueden devolverse con trazabilidad y se aplican
  automáticamente al restante de la factura final sin alterar su total fiscal.
- Cada pieza o mano de obra conserva su propia garantía y puede originar un
  reingreso enlazado a la cobertura correspondiente.
- La entrega identifica y firma a quien retira el equipo; los equipos listos no
  retirados conservan fecha límite, avisos, días de gracia y cargos configurables.
- El taller incorpora historial unificado por IMEI/serial e indicadores de
  ingresos, costo de piezas, mano de obra, beneficio, margen y tiempo de ciclo.
- El portal privado del cliente refleja presupuesto, anticipos, restante,
  garantía por partida y estado de retiro sin revelar identificadores completos.

### Equipos usados, inventario y documentos

- La compra de equipos usados a particulares registra identidad, procedencia,
  evaluación, pago y firmas en un contrato A4, y crea la unidad serializada en
  inventario sin cantidades ambiguas.
- La búsqueda por IMEI reconoce correctamente las unidades recibidas y conserva
  batería, capacidad, color, costo, descripción comercial y estado individual.
- Recibir un equipo usado como parte de pago permite identificar a una persona
  solo para esa operación, reflejar la tasación, el motivo y el restante cobrado
  en la factura.
- VELO TECH POS mantiene fuera de su navegación el conduce, documento reservado
  para el flujo comercial de VELO POS.

### Punto de Venta y continuidad

- Las pestañas abiertas muestran el cliente seleccionado y el tipo de documento
  para distinguir rápidamente facturas, cotizaciones y conduces.
- Facturas, cotizaciones y conduces pueden guardarse como borradores desde el
  carrito o al cerrar una pestaña, y recuperarse sin límite de tiempo hasta que
  se conviertan, eliminen o finalicen.
- La impresión de facturas y recibos detalla los anticipos, equipos recibidos,
  descuentos aplicados y la razón del monto restante.

## 1.47.4 — 2026-08-27

### Continuidad y control del Punto de Venta

- Los tickets abiertos del carrito se recuperan después de cerrar inesperadamente
  el sistema o perder la energía, incluyendo cliente, artículos, descuentos,
  cargos y tipo de documento.
- El administrador y el superadministrador configuran los límites que aplican al
  cajero para descuentos, cambios de precio y asignación inicial de crédito; sus
  propias operaciones continúan sin esas restricciones.
- Los cambios manuales de precio pueden aumentar o reducir el valor únicamente
  para la venta actual y solicitan autorización al superar el monto configurado.

### Facturas, crédito y documentos

- Las facturas a crédito incluyen las líneas de firma «Entregado por» y «Recibido
  por», con el cajero y el cliente correspondientes, en todas las plantillas.
- Corregir o reajustar una factura conserva internamente su trazabilidad, estado
  de crédito y comprobante, sin imprimir al cliente observaciones técnicas.
- Las vistas de factura, cotización y conduce utilizan encabezado y acciones
  fijas, contenido desplazable y botones más compactos.
- El cálculo de productos con ITBIS incluido mantiene separados la base imponible
  y el impuesto sin alterar el precio final mostrado ni el total cobrado.

### Cargos y conduces

- Envío, obra y otros cargos permanecen separados de los artículos, pero se
  guardan, imprimen y suman al total de facturas y cotizaciones.
- Los conduces también admiten cargos adicionales como referencia separada, sin
  convertir sus productos en una venta fiscal ni descontar inventario al crearlos.
- Un conduce puede convertirse total o parcialmente en venta desde el Punto de
  Venta, conservando cliente, artículos, notas y cargos pendientes, con protección
  contra duplicados y reapertura correcta si la factura vinculada se anula.
- Se actualizaron la guía interactiva, la documentación de flujos y el roadmap
  para reflejar el comportamiento completo de esta versión.

## 1.47.3 — 2026-08-26

### Controles configurables para el cajero

- Administrador y superadministrador pueden definir desde Configuración el
  descuento máximo que un cajero aplica sin contraseña.
- El cambio manual de precios puede habilitarse o deshabilitarse para cajeros y
  admite una reducción máxima en pesos por unidad antes de solicitar autorización.
- Estas restricciones no limitan al administrador ni al superadministrador; ambos
  conservan control total y pueden autorizar al cajero cuando exceda los límites.

### Facturas, cotizaciones y cargos de servicio

- «Agregar envío u otro cargo» suma correctamente obra, envío o cualquier cargo
  adicional y lo guarda como un artículo de servicio dentro del documento.
- Los cargos están disponibles tanto en facturas como en cotizaciones y también
  se conservan cuando una orden compartida llega al Punto de Venta.
- Una devolución de estos artículos de servicio no modifica las existencias del
  inventario.

### Carrito y conduces desde el Punto de Venta

- El panel del carrito se puede ampliar o reducir arrastrando su división; el
  tamaño elegido queda guardado para la próxima vez que se abra el sistema.
- El carrito incorpora el tipo «Conduce» para guardar una entrega no fiscal sin
  cobrar, generar impuestos ni descontar inventario.
- Los conduces creados en el POS aparecen en Conduces y administrador o
  superadministrador pueden anularlos conservando su historial.

### Guía actualizada

- Los recorridos interactivos explican los nuevos tipos de documento, los cargos,
  el carrito ajustable, los controles del cajero y la gestión de conduces.

## 1.40.0 — 2026-08-15

### Cotizaciones integradas al punto de venta

- «Confirmar venta» envía la cotización completa al POS y abre automáticamente
  el punto de venta para terminar el cobro con todas sus herramientas.
- Conserva cliente, contacto, sucursal, artículos, precios, descuentos, cargos,
  vendedor, notas y preferencias de pago; la cotización solo se elimina cuando
  la venta queda confirmada correctamente.

### Importación ALL IN ONE y controles documentales

- La importación destructiva reinicia también las secuencias de comprobantes,
  los asientos contables, balances y períodos para comenzar desde una base limpia.
- Cada recibo nuevo mantiene un correlativo propio al reemplazar una factura
  anulada, sin reutilizar la numeración financiera anterior.

### Precios, montos e impresión

- Los campos monetarios muestran separadores y dos decimales mientras se escribe,
  por ejemplo `1,000.00` y `50,000.00`.
- Las facturas impresas muestran correctamente el precio unitario final con ITBIS.
- El conduce elimina Estado y Origen, coloca Observaciones debajo de los artículos
  y baja el espacio de Cédula para facilitar el llenado manual.

## 1.36.2 — 2026-08-03

### Importación All-in-One conciliada

- Recupera facturas cuyo encabezado legado declara total cero cuando sus líneas
  permiten reconstruir el importe de forma exacta y verificable.
- Reconstruye descuentos omitidos por el exportador de Equiparts comparando el
  detalle bruto con el total cobrado; conserva precio, cantidad y total original.
- Prorratea el descuento por línea y recalcula subtotal e ITBIS sin inflar las
  facturas impresas, dejando la conciliación identificada y auditada.
- Mantiene el bloqueo para diferencias no conciliables, balances imposibles,
  referencias huérfanas o cualquier importación que no cierre CxC.

### Recuperación y continuidad fiscal

- Incorpora una recuperación guiada de NCF mal formados con vista previa,
  confirmación explícita, respaldo, transacción y auditoría por documento.
- Los correlativos saltados que nunca fueron emitidos quedan en una cola segura
  y se utilizan antes de continuar el rango, sin retroceder el contador fiscal.
- Los reportes 607/608 bloquean la impresión si detectan un NCF inválido y Ventas
  diferencia correctamente un NCF tradicional de un e-CF.
- Se impide emitir un e-CF adicional sobre una venta que ya posee NCF tradicional.

### Servidor y red multi-terminal

- Distingue direcciones LAN, Tailscale y redes virtuales/NAT como Parallels para
  no recomendar una IP inaccesible a las demás terminales.
- La consola del servidor queda protegida visualmente y en backend: no puede
  eliminarse ni perder acceso administrativo a los negocios.
- La regla de firewall permite el puerto del servidor desde la subred local aun
  cuando Windows haya clasificado incorrectamente el perfil de red.

## 1.36.1 — 2026-08-03

### Recuperación fiscal por empresa

- Corrige la normalización de v1.36.0: un NCF mal formado conserva su valor
  original como evidencia y nunca se transforma en otro comprobante válido.
- Cada empresa y cada tipo de NCF recalculan su próximo correlativo desde sus
  propios documentos válidos; ninguna numeración se comparte entre negocios.
- La recuperación crea un respaldo antes de actuar y no baja la secuencia si
  encuentra un comprobante válido posterior emitido después de actualizar.
- Configuración muestra los NCF completos, diferencia «Último usado» y
  «Próximo», y permite a un superadministrador corregir o retirar secuencias.
- Toda corrección exige motivo, genera backup y auditoría; una secuencia sin uso
  puede eliminarse y una utilizada solo se desactiva para conservar historial.

### All-in-One en servidor y terminales

- La carpeta se elige en la PC del usuario y los cuatro CSV validados se envían
  al servidor dueño de la empresa activa, sin mezclar datos entre negocios.
- La importación remota dispone de hasta diez minutos en lugar del timeout
  general de ocho segundos, evitando falsos avisos `SERVER_OFFLINE`.
- Una pérdida real de conexión ya no afirma que hubo reversión: advierte que el
  resultado debe verificarse antes de reintentar la operación.
- Se agregan regresiones para recuperación desde v1.36.0, secuencias protegidas,
  retiro auditable, transporte de CSV y timeout prolongado.

## 1.36.0 — 2026-08-03

### Importación All-in-One segura

- El importador de Equiparts valida por completo archivos, encabezados,
  identidades, fechas, montos y comprobantes antes de modificar la empresa.
- Cada importación crea un respaldo real, se ejecuta como una operación atómica
  y restaura los datos si falla la integridad de ventas, inventario o CxC.
- Solo un administrador puede importar y la operación se bloquea mientras
  exista una caja abierta, evitando mezclar datos migrados con actividad viva.
- Se conservan teléfonos, WhatsApp, RNC, condición fiscal, ITBIS y exenciones de
  las facturas históricas sin duplicar clientes al repetir una importación.
- Los recibos históricos aplicados a varias facturas se reconstruyen como un
  solo abono con todas sus distribuciones, saldo anterior y saldo posterior.

### Secuencias fiscales y comprobantes

- Las secuencias NCF de serie B se normalizan con longitud y tipo estrictos para
  impedir que un número de factura interna contamine el comprobante fiscal.
- El sistema detecta y repara referencias o secuencias mal formadas, creando un
  respaldo automático antes de efectuar cualquier corrección.
- El diagnóstico del sistema y la configuración de sucursales utilizan la misma
  validación fiscal, por lo que la vista, la emisión y la reparación coinciden.
- Se agregan pruebas de regresión del importador, recibos multifactura,
  idempotencia, integridad transaccional y secuencias NCF.

## 1.35.1 — 2026-07-31

### Ventas, abonos y caja resilientes

- Las ventas y los abonos incorporan confirmaciones idempotentes: un doble clic,
  una respuesta perdida o un reintento de red ya no duplica documentos, cobros,
  inventario, caja ni cuentas por cobrar.
- La misma operación no puede reutilizarse alterando productos, cliente, monto,
  método, cuenta financiera o distribución entre facturas.
- El POS recupera ventas y recibos que SQLite ya confirmó, abre el display sin
  esperar recargas secundarias y evita quedar indefinidamente en «Procesando».
- Las anulaciones de ventas y abonos son recuperables y conservan sincronizados
  inventario, balance, caja, bancos y contabilidad.
- Abrir y cerrar caja tolera respuestas perdidas; cerrar caja ya no abre ni
  imprime automáticamente el reporte.
- Convertir una cotización en factura utiliza la misma protección contra cobros
  duplicados y no depende de una segunda consulta para mostrar el documento.

### Datos, diagnóstico e impresión

- Las recargas concurrentes descartan respuestas antiguas y cada consulta
  secundaria puede fallar de forma independiente sin vaciar clientes, abonos o
  sesiones que ya estaban visibles.
- El diagnóstico financiero entiende correctamente que el precio de venta ya
  incluye ITBIS y revisa operaciones duplicadas, trazabilidad de caja, bancos y
  residuos contables de anulaciones.
- Brother QL permanece en el canal independiente de etiquetas y Epson ET-4810
  se identifica como impresora de hojas; ninguna impresión se envía antes de
  pulsar «Imprimir» en el display.
- Se agregan regresiones automatizadas para respuestas perdidas, doble clic,
  carga fuera de orden, caja, diagnóstico financiero y perfiles de impresora.

## 1.34.2 — 2026-07-30

### Caja y anulaciones

- Corrige los resúmenes de caja que podían conservar en el total una factura
  anulada y mostrar el doble aunque el desglose por método estuviera correcto.
- Al anular una factura, el total y la cantidad de ventas de su sesión se
  reconstruyen desde las facturas vigentes en vez de restar sobre un cache.
- Migración automática para conciliar sesiones históricas ya afectadas sin
  eliminar facturas anuladas ni modificar su auditoría.
- El resumen visual y el diagnóstico del sistema usan la misma fuente vigente,
  excluyendo cotizaciones, devoluciones y documentos anulados.

### Clientes y WhatsApp

- Los teléfonos de clientes nuevos, números adicionales y representantes
  comienzan con el prefijo internacional `1`.
- Un número dominicano de 10 dígitos se normaliza automáticamente:
  `8091234567` pasa a `18091234567`.
- El prefijo no se duplica si el número ya comienza con `1`; un `1` sin número
  no se guarda como teléfono válido.
- Los clientes antiguos con teléfonos de 10 dígitos también se corrigen al
  abrir WhatsApp, sin reescribir sus datos históricos.

## 1.34.1 — 2026-07-30

### Abonos y cuentas por cobrar

- Corrige el caso donde anular un abono podía sumar su monto sobre un balance
  desfasado y producir una deuda mayor que las facturas realmente pendientes.
- La anulación reconstruye la CxC desde facturas, devoluciones y abonos vigentes
  cuando toda la cuenta posee trazabilidad documental.
- Migración automática y conservadora para reparar balances ya inflados: solo
  actúa cuando el exceso coincide exactamente con los abonos anulados y no
  existen saldos vivos sin factura.
- Caja vuelve a mostrar únicamente abonos vigentes; los anulados permanecen en
  «Ver historial» para auditoría y reimpresión.
- La opción de corregir un abono ahora aclara que primero anula y luego abre un
  formulario nuevo que el usuario debe revisar y confirmar.

### Precios e ITBIS

- El detalle de Ventas muestra el precio unitario final con ITBIS incluido, de
  forma consistente con el estado de cuenta y el precio realmente cobrado.
- El desglose fiscal se identifica claramente como «Base sin ITBIS»,
  «ITBIS» e «Importe», evitando presentar la base neta como precio de venta.
- Nuevas pruebas reproducen dos abonos anulados, uno vigente, un balance
  previamente desfasado y la reparación automática sin inflar la deuda.

## 1.34.0 — 2026-07-30

### Centro de impresión inteligente

- Nuevo Centro de impresión que reúne impresoras, rutas por departamento,
  plantillas, etiquetas, calibración y diagnóstico en una sola área organizada.
- Facturas, recibos, reportes y etiquetas mantienen impresoras independientes;
  una impresora de etiquetas ya no se mezcla con la configurada para documentos.
- El POS permite elegir rápidamente entre las impresoras disponibles cuando hay
  más de una, sin alterar la preferencia permanente del negocio.
- Monitor en tiempo real que refresca impresoras al enfocar la aplicación y cada
  cuatro segundos, informa desconexión, pausa, falta de papel o error cuando el
  controlador lo reporta y bloquea envíos a colas no disponibles.
- La detección utiliza nombre, descripción, opciones del controlador y familia
  del modelo para separar impresoras térmicas, de documentos y de etiquetas.
- Diagnóstico de plantillas y rutas con vista previa para detectar medidas,
  destino o configuración incompatible antes de imprimir.

### Etiquetas y códigos de barras

- Se separan el ancho físico del rollo y el ancho real de cada etiqueta, evitando
  que la vista previa estire una etiqueta de 50 mm al medio detectado de 108 mm.
- Diseñador y salida física comparten el mismo motor de renderizado, medidas,
  márgenes, separación, DPI y calibración guardada por impresora y terminal.
- Vista previa compacta y proporcional, sin espacios de página engañosos, con
  centrado, límites seguros y eliminación del código humano duplicado.
- Preflight de impresora y medio antes de imprimir, con mensajes accionables y
  actualización automática al conectar, desconectar o cambiar una impresora.

### Documentos, abonos y operación

- Anulación profesional de abonos: revierte sus aplicaciones, restaura los
  balances de las facturas y retira el ingreso de Caja conservando el recibo
  anulado para auditoría; luego puede registrarse correctamente uno nuevo.
- Las ventas ajustadas conservan su documento original, muestran el resultado
  vigente en Ventas y permiten reimprimir la versión ajustada sin duplicarla.
- La numeración migrada conserva los identificadores originales y continúa su
  secuencia; los documentos nuevos usan la numeración predeterminada cuando no
  existe una migración aplicable.
- Solo una factura interna de consumidor final sin comprobante fiscal puede
  reutilizar de forma controlada su número tras anularse; NCF, recibos y demás
  documentos emitidos conservan su número ocupado para trazabilidad.
- Reportes segmentados por detalle, mayorista y empresa, con impresión y PDF
  coherentes con los filtros de gestión seleccionados.

### Calidad y compatibilidad

- Cobertura ampliada para perfiles de impresión, detección de etiquetas,
  preflight, abonos, correcciones, numeración y flujos multi-negocio.
- Release verificado contra la base migrada sin alterar ventas, pagos ni
  relaciones históricas.

## 1.33.1 — 2026-07-29

### Etiquetas e impresoras

- Corrige la regresión que sumaba el margen lateral al alto físico y podía
  desplazar el contenido hasta producir etiquetas en blanco. El avance vuelve a
  ser exclusivamente `alto de etiqueta + separación`.
- Nuevo asistente **Detectar y calibrar** dentro del módulo de Etiquetas:
  combina nombre, nombre visible y descripción del controlador para reconocer
  el modelo y sugerir perfil, ancho y DPI.
- La prueba física muestra marco, esquinas, cruz central, medidas y ajustes X/Y;
  el sistema solo confirma que fue enviada después de recibir una respuesta
  satisfactoria del proceso de impresión.
- Ancho, alto, separación, sensor, DPI y desplazamientos se guardan por
  impresora y por terminal. Cambiar de impresora recupera su propia calibración
  sin modificar la de las demás.
- Controles guiados de centrado en pasos de 0.5 mm, vista previa inmediata,
  indicador de confianza de detección y aviso cuando el controlador no puede
  conocer el rollo físico instalado.
- La antigua prueba del Diseñador utiliza ahora el mismo documento validado y
  deja de mostrar un éxito falso cuando el trabajo fue rechazado.

## 1.33.0 — 2026-07-29

### Ventas a crédito y abonos

- Las ventas a crédito permiten registrar un pago inicial y conservan en la
  factura el importe adelantado y el balance pendiente.
- Un importe recibido inferior al total convierte la operación en crédito,
  registra el cobro real en Caja y deja únicamente la diferencia en CxC.
- Los abonos pueden distribuirse entre varias facturas en un solo recibo,
  mostrando en vivo cuánto se aplicó, cuáles quedaron saldadas y qué balance
  conserva cada documento.
- Caja, Ventas, Clientes, Reportes y Contabilidad reflejan el mismo abono sin
  duplicar ingresos. El recibo enumera todas las facturas y montos aplicados.
- Una factura anulada no admite abonos y una factura con cobros aplicados no
  puede anularse sin procesar formalmente el reembolso o reverso.

### Reportes y administración

- Reportes financieros filtrables por ventas al detalle o mayoristas y por
  clientes persona o empresa, incluyendo combinaciones de ambos segmentos.
- Nuevos indicadores de ticket promedio, clientes principales y detalle de
  facturas incluidas; el PDF y la impresión respetan los filtros seleccionados.
- Los abonos multifactura se atribuyen a cada segmento solo por el importe
  realmente aplicado a sus facturas.
- Las correcciones de productos muestran cualquier excedente que quede a favor
  del cliente para evitar saldos ocultos o aplicaciones automáticas ambiguas.

### Impresión, PDF y comunicación

- Los recibos de abono utilizan la plantilla e impresora global configuradas y
  pueden reabrirse, reimprimirse o guardarse desde Clientes, Caja y Ventas.
- Etiquetas usa el generador de códigos local, valida que todos los SVG estén
  completos antes de imprimir y abre el selector del sistema si la impresora
  guardada ya no está instalada.
- El alto, ancho, separación y perfil físico de las etiquetas se conservan en
  el despacho de impresión para evitar páginas vacías o códigos recortados.
- Los botones de WhatsApp intentan abrir primero la aplicación instalada y
  conservan WhatsApp Web como alternativa segura.
- Los PDF usan el primer nombre, primer apellido y número documental del
  comprobante para producir nombres de archivo identificables.
- El POS incorpora una casilla de notas que queda guardada e impresa con la
  venta.

### Migración y verificación

- Nueva tabla de aplicaciones de pago para relacionar un único recibo con
  múltiples facturas, compatible con pagos históricos de una sola factura.
- La migración fue probada sobre una copia consistente de la base importada:
  2,494 ventas y 2,699 pagos históricos conservaron sus conteos, importes y
  huellas, sin registros huérfanos.
- Pruebas funcionales, financieras, de CxC, correcciones, impresión,
  empaquetado, multi-negocio y servicio Windows aprobadas antes del release.
- Se conserva sin modificar el NCF histórico duplicado `B0100000046` para que
  su conciliación fiscal se realice separadamente con los documentos fuente.

## 1.30.0 — 2026-07-27

### Corrección controlada de facturas

- Una factura emitida ya puede corregirse sin borrar ni reemplazar su identidad
  original: permite cambiar cantidades, quitar productos y agregar productos.
- Las reducciones generan la nota de crédito correspondiente y los aumentos
  quedan documentados y enlazados, manteniendo inventario, caja, crédito,
  contabilidad e impuestos consistentes.
- Ventas conserva una sola operación visible, marcada como `Ajustada`, con su
  total vigente; los documentos compensatorios permanecen disponibles en la
  auditoría sin duplicar la venta para el usuario.
- La factura ajustada puede reimprimirse o guardarse en PDF como copia
  consolidada, mostrando cantidades vigentes, créditos aplicados, total actual,
  referencia original y NCF original.
- La devolución física y la nota de crédito monetaria quedan diferenciadas: es
  posible acreditar un importe sin simular entrada de mercancía al inventario.

### Seguridad, fechas y auditoría

- La fecha operativa puede corregirse sin alterar la fecha fiscal, el NCF, la
  fecha técnica de creación ni las fechas reales de cobro, caja e inventario.
- Nuevos permisos por rol, motivo obligatorio, prevención de doble confirmación,
  control de concurrencia e historial inmutable de cada corrección.
- Se crean respaldos automáticos antes de activar correcciones de facturas,
  correcciones de productos o realinear una numeración histórica.

### Numeración e impresión

- Cuando existen facturas importadas, las nuevas facturas continúan la
  numeración histórica máxima compartida entre contado y crédito. Una
  instalación sin datos importados conserva la numeración predeterminada
  `FAC-000001` / `FCR-000001`.
- Las facturas importadas se identifican por su número documental real y no por
  el ID técnico interno de la base de datos.
- El encabezado de factura/recibo en A4 y Carta es más compacto y discreto.

### Verificación

- Pruebas de regresión para correcciones de fecha, productos, inventario,
  devoluciones, notas de crédito, reimpresión, numeración importada, documentos,
  finanzas y servicio multi-terminal.

## 1.29.4 — 2026-07-24

### Corregido

- Los módulos activados desde el panel (p. ej. Conduces) ya no desaparecen del
  menú al reiniciar la aplicación: la activación de cualquier módulo se carga
  correctamente al arrancar.

## 1.29.3 — 2026-07-24

### Etiquetas

- Calibrador de posición en el diseñador: ajuste fino horizontal y vertical en
  milímetros para centrar el contenido en la etiqueta física, con vista previa
  en vivo y una impresión de prueba (marco del tamaño de la etiqueta con cruz al
  centro) para verificar y afinar la posición.

## 1.29.2 — 2026-07-24

### Etiquetas

- El código de barras ahora escala al ancho disponible de la etiqueta (viewBox
  responsivo): con un margen configurado ya no se recorta el código ni el texto.

## 1.29.1 — 2026-07-24

### Etiquetas

- El "Margen de página" del diseñador ahora sí se aplica (margen horizontal),
  sin alterar la altura de página para no provocar deriva entre etiquetas.
- El ancho de la etiqueta es una sola fuente de verdad: sincronizado entre el
  módulo Etiquetas, el diseñador y la impresión.
- El preview del diseñador detecta la impresora seleccionada (ancho/DPI del
  medio), se muestra a tamaño real aproximado y avisa si el diseño no coincide
  con el medio, con opción de igualarlo.

### Conduce

- Al cobrar con "Generar conduce", primero se imprime la factura y luego, de
  forma automática y sin solaparse, el conduce (que ya queda guardado en el
  módulo Conduces).
- Nuevo botón "Generar conduce" en el detalle de una venta ya realizada: crea el
  conduce, lo guarda en Conduces y lo imprime. Es idempotente: no duplica si la
  factura ya tenía uno.

### Facturación

- Las "Observaciones" de la factura A4 se pueden personalizar desde
  Configuración, conservando el texto por defecto si se deja vacío.

## 1.29.0 — 2026-07-24

### Impresión y facturación

- Tamaño del logo en la factura configurable en tres opciones (pequeño, mediano,
  grande) para las plantillas de hoja (A4/Carta), con vista previa en vivo.
- La tasa de cambio ya no se imprime en la factura: solo el equivalente en USD.
- Salida de impresión coherente al cobrar: si no se elige una impresora, la
  plantilla por defecto es la configurada en Configuración (carta o térmica);
  al elegir una impresora, el sistema detecta su tipo y ajusta la plantilla
  compatible. La plantilla usada queda guardada en la venta y se respeta al
  reimprimir.
- Densidad de impresión térmica configurable (normal, oscura, máxima) para
  cuando la impresión térmica sale muy clara.

### Etiquetas

- El ancho configurado en milímetros es ahora el ancho real de la etiqueta: el
  código de barras y el texto se ajustan a ese ancho y ya no desbordan el papel.

### Interfaz

- Modal de detalle de venta y otros modales con tablas anchas: contenido
  compactado que cabe sin desplazamiento horizontal y con los botones siempre
  visibles.
- Corrección: los cargos adicionales dejaban de imprimirse dos veces en la
  factura.

## 1.28.0 — 2026-07-24

### POS y facturación

- Conversión opcional del total de DOP a USD con la tasa de venta vigente,
  modificación manual y recálculo inmediato; la tasa y el equivalente quedan
  congelados en la factura y aparecen en todas las plantillas.
- Cargos adicionales por envío u otros conceptos, integrados al total, caja,
  crédito, reimpresión, PDF e historial.
- Fecha de emisión seleccionable al cobrar y cambio histórico auditado por
  administradores, manteniendo alineados venta, caja, bancos y NCF.
- Teléfono ocasional tipado en el cobro y teléfonos múltiples por cliente
  (`Teléfono`, `Celular` y `Flota`) con número principal.
- Órdenes de despacho cobradas en caja admiten descuentos autorizados y cargos
  sin desbloquear artículos o precios reservados.

### Documentos, impresión y comunicación

- WhatsApp vuelve a abrirse localmente en todas las terminales; el mensaje
  predeterminado ahora puede editarse antes de enviarlo.
- Los conduces solicitados al cobrar se guardan formalmente en el módulo,
  conservan su relación con la factura y luego se imprimen.
- Destinos de impresión configurables para elegir impresora, perfil de papel y
  plantilla en cada venta.
- Secuencia de facturas al contado personalizable junto a la configuración NCF,
  sin permitir reutilizar números ya emitidos.
- Facturas importadas de Equiparts conservan el mismo número histórico en
  ventas, reimpresión, PDF y factura.

### Caja, etiquetas y seguridad

- Las sesiones de caja cuentan las unidades vendidas en lugar de mostrar cero.
- Impresión de etiquetas centralizada, previsualización endurecida y perfil
  validado para 2Connect 2C-LP427B de 108 mm/203 dpi.
- Validación de descuentos superiores al 10% también en el proceso principal,
  con autorización de un administrador, token de un solo uso y auditoría.
- Fechas inválidas, rutas ajenas al PDF temporal de WhatsApp y formatos horarios
  incompatibles con SQLite quedan rechazados.
- Pruebas de regresión para teléfonos, cargos, USD, fechas, caja, numeración y
  conduces.

## 1.27.0 — 2026-07-23

### Corregido

- Las cantidades del POS aceptan varios dígitos sin perder el foco.
- Las cotizaciones se eliminan realmente y ya no pasan por la anulación de facturas.
- Crear una cotización no mueve inventario, caja, crédito, cuentas financieras ni contabilidad.
- Los reportes financieros excluyen cotizaciones.
- Convertir una cotización genera la factura y elimina correctamente el documento de origen.
- Facturar un conduce genera también el asiento contable de la factura.
- Los reportes de abonos muestran el correlativo documental y no el ID técnico.
- El reinicio total y la migración integral reinician correctamente los correlativos
  internos sin mezclar documentos de dos negocios.
- La interfaz usa “Cotizar/Crear cotización” en vez de “Cobrar” cuando corresponde.

### Nuevo

- **Velo POS Server Service** para Windows: mantiene datos y terminales disponibles
  aunque la interfaz de la PC servidor esté cerrada.
- Supervisor con un worker SQLite aislado por negocio, gateway único en el puerto
  8443 y recuperación automática ante fallos.
- Dos instaladores independientes: Servidor y Terminal, con canales de actualización
  separados para impedir que una edición reemplace accidentalmente a la otra.
- Migración segura al instalar Servidor: respaldo previo, copia sin borrar el origen
  y conservación de datos/backups al desinstalar.
- Negocio seleccionado por terminal; cambiarlo ya no reinicia ni modifica el servidor
  o las demás cajas.
- Asignación de cada terminal a todos los negocios o a un negocio específico.
- Prueba automatizada del gateway, autenticación, aislamiento y routing multi-negocio.
- Secuencias independientes para facturas al contado, facturas a crédito, cotizaciones,
  notas de crédito, abonos, recibos, pagos a proveedores, conduces y reportes.
- Números documentales anulados o eliminados no se reutilizan.
- PDF por WhatsApp desde facturas, cotizaciones y conduces, reutilizando la plantilla de impresión.
- Pruebas de regresión específicas para numeración, cotizaciones no financieras,
  eliminación, cantidades y exclusión de reportes.

## 1.26.1 — 2026-07-22

### Nuevo

- Clientes de tipo **Persona** o **Empresa**, conservando como personas todos los registros existentes.
- Representantes empresariales con cargo, documento, teléfono, correo, contacto principal y permisos operativos.
- Búsqueda de empresas por razón social, nombre comercial, RNC o representante.
- Precio preferido de detalle/mayorista y correo de facturación por empresa.
- Importación opcional de empresas con representante principal.
- Selector permanente de cliente en el POS antes de agregar artículos, con búsqueda por empresa, persona o representante.

### Integrado

- POS, cotizaciones, Preventa y Despacho, facturas, crédito, conduces y envíos mantienen la empresa y su representante.
- Las cuentas por cobrar y los abonos permanecen consolidados en la empresa.
- El precio preferido cambia automáticamente el catálogo y recalcula las líneas no modificadas del carrito; los precios autorizados manualmente se respetan.
- Plantillas térmicas, carta, media carta, NCF, conduce, reimpresión y PDF muestran `Solicitado por` cuando corresponde.
- Abonos y recibos guardan y muestran `Pagado por`; estados de cuenta y facturas pendientes identifican al representante de cada operación.
- Ventas, conduces, envíos y búsqueda global encuentran operaciones por representante.
- Clientes separa Personas y Empresas; cada empresa ofrece un panel de representantes con facturas, cotizaciones, crédito pendiente y abonos atribuidos.

### Seguridad e historial

- Empresa y representante se validan nuevamente en el proceso principal; no se confía en texto enviado por la interfaz.
- Snapshots documentales conservan razón social, dirección, contacto y representante aunque se editen o desactiven después.
- Los abonos conservan su propio snapshot del representante, independiente de cambios posteriores en el contacto.
- Solo flujos internos verificados pueden reutilizar snapshots históricos.
- Reinicio total, importación y rollback incluyen correctamente la nueva tabla de representantes y los conduces relacionados.

### Verificación

- Pruebas específicas cubren empresa, representante, documento único, selector y precios del POS, preventa, crédito, abonos, conduce, envío y persistencia histórica.
- 284 comprobaciones automatizadas aprobadas; migraciones y estructura del instalador verificadas para Velo POS 1.26.1.

## 1.25.0 — 2026-07-22

### Nuevo

- Módulo **Preventa y Despacho** para preparar órdenes en una terminal, cobrarlas en caja y confirmar la entrega.
- Órdenes compartidas `OC-XXXXXX` con reserva temporal de inventario y sincronización multi-terminal.
- Colas separadas de Caja, Entrega, Todo activo e Historial.
- Búsqueda por orden, cliente, RNC/cédula, artículo y vendedor.
- Avisos visuales y sonoros para nuevas órdenes y mercancía lista para entregar.
- Activación del módulo, permisos por rol, tiempo de reserva y sonido configurables por Superadmin.
- Detalle completo y trazabilidad de terminales, usuarios y estados.

### Mejorado

- Búsqueda de clientes registrados al enviar órdenes a caja.
- Regreso automático a la cola después de cobrar una orden compartida.
- Disponibilidad del POS calculada descontando reservas activas.
- Numeración de tickets reutilizable: al cerrar todos vuelve correctamente a Factura #1.
- Campos de descuento porcentual y por monto permiten escritura continua sin perder el foco.

### Corregido

- El indicador de Preventa desaparece inmediatamente al cancelar, cobrar, entregar o vencer la última orden aplicable.
- Protección contra doble cobro y contra ventas directas que consuman inventario reservado.
- Cancelar una factura vinculada retira también su orden del flujo de entrega.

### Verificación

- 254 comprobaciones automatizadas aprobadas antes de preparar la publicación.
- Validación de empaquetado confirma todos los módulos del proceso principal incluidos en el instalador.
