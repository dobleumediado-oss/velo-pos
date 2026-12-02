# Lista de prueba en Windows — VELO TECH POS 1.68.0 (lo nuevo)

[← Volver a CLAUDE.md](../CLAUDE.md) · Complementa la guía general: [Piloto real en Windows](tech-windows-pilot.md)

Esta lista cubre **solo lo nuevo de la 1.68.0** (inventario TECH). Los 14 criterios de la guía general siguen valiendo.
Úsala en una PC limpia, con los instaladores piloto del commit `fbe204d`. **Nunca uses la base de un cliente.**

**Probador:** ____________  **Fecha:** ____________  **PC:** ____________  **Impresora:** ____________  **Lector:** ____________

Marca cada casilla. Si algo falla, anota qué viste y pon una captura. Un fallo marcado **(obligatorio)** detiene la publicación.

## 0. Antes de empezar

- [ ] Los instaladores bajados coinciden con las sumas del archivo `pilot-checksums.txt`.
- [ ] Instalé **Velo Tech POS** (Terminal). Si pruebas Server, también **Velo Tech POS Server**.
- [ ] La ventana de entrada dice «Velo Tech POS» y la versión es **1.68.0**.
- [ ] Entré con un administrador de la base de prueba.

## 1. Actualizar desde la versión anterior (obligatorio)

- [ ] Instalé primero la **1.67.0** de VELO TECH POS y cargué unos productos y equipos de prueba.
- [ ] Actualicé a la 1.68.0 sin perder nada: mismos productos, mismos equipos, mismas ventas.
- [ ] La app abrió sin errores y el inventario se ve igual que antes.
- [ ] Verifiqué que VELO TECH POS **no** ofrece el instalador de VELO POS ni al revés.

## 2. Las 8 áreas del Inventario

- [ ] En Inventario veo: Resumen, Dispositivos, Accesorios e insumos, Servicios, Movimientos, Reposición, Auditoría e Inteligencia.
- [ ] **Servicios** me lleva al taller de reparaciones de siempre.
- [ ] En **Dispositivos** veo la tabla de equipos con IMEI, variante, condición y estado.
- [ ] Busco un equipo por **IMEI** y lo encuentra (también escribiendo solo parte del número).
- [ ] Busco por nombre sin poner tildes (por ejemplo «camara» o «bateria») y lo encuentra.
- [ ] Filtro por estado y ordeno por una columna.
- [ ] Guardo una vista con «Guardar vista», salgo de la app, vuelvo a entrar y la vista sigue ahí.
- [ ] Exporto a Excel y el archivo abre bien, con los equipos que filtré.

## 3. Ficha del equipo y cambios de estado

- [ ] Abro la **ficha completa** de un equipo y veo su historial.
- [ ] Cambio el estado de un equipo (por ejemplo a «Pendiente de inspección») con un motivo escrito.
- [ ] El equipo en ese estado **no se puede vender** en el Punto de Venta.
- [ ] Lo regreso a «Disponible» y vuelve a aparecer para vender.
- [ ] Un usuario que no es administrador **no** puede dar de baja un equipo.

## 4. Reservar un equipo para un cliente (obligatorio)

- [ ] Desde Inventario → **Más operaciones → Reservas de equipos**, reservo un equipo para un cliente registrado.
- [ ] En el Punto de Venta, con **otro** cliente, ese equipo **no** se deja vender.
- [ ] Con el **cliente que lo reservó**, el equipo aparece y se factura bien.
- [ ] Al facturar, la reserva pasa a «convertida».
- [ ] Cancelo otra reserva pidiéndome un motivo, y el equipo vuelve a estar disponible.

## 5. Etiquetas con QR (necesita impresora y lector)

- [ ] En Dispositivos selecciono equipos y uso **Imprimir etiquetas**.
- [ ] La etiqueta sale bien en la impresora, sin cortes, con el nombre, el precio y el código QR.
- [ ] La etiqueta **no** muestra costos.
- [ ] Escaneo el QR con el lector (o escribo el código) en **Buscar IMEI** y me abre el equipo correcto.
- [ ] Un código alterado o inventado dice «Código no reconocido».

## 6. Importar equipos desde Excel o CSV

- [ ] En **Más operaciones → Importar equipos (Excel/CSV)** descargo la plantilla.
- [ ] La lleno con 3 equipos de prueba, uno de ellos con un IMEI repetido a propósito.
- [ ] La vista previa me marca el IMEI repetido como error y no guarda nada todavía.
- [ ] Importo solo las filas válidas y aparecen en Dispositivos.
- [ ] Probé también un archivo con todas las filas buenas: entran todas o ninguna.

## 7. Registro de un equipo con datos avanzados

- [ ] Al registrar un equipo puedo poner un **segundo IMEI** y otros datos opcionales.
- [ ] Si repito un IMEI (o el segundo IMEI de otro equipo), me lo rechaza.
- [ ] Buscar por el segundo IMEI encuentra el equipo.

## 8. Permiso «Ver costos y márgenes» (obligatorio)

- [ ] Con un **cajero** sin ese permiso, Inventario **no muestra** costos, márgenes ni beneficios.
- [ ] El mismo cajero no puede cambiar el costo de un producto.
- [ ] Le doy el permiso a ese cajero y ya los ve.
- [ ] El administrador siempre los ve.
- [ ] Anoto cualquier otra pantalla donde ese cajero **sí** vea costos (Reportes y Compras todavía los muestran; es conocido).

## 9. Inteligencia y recomendaciones

- [ ] En **Inteligencia** veo capital invertido, valor comercial, beneficio potencial y margen.
- [ ] Abro **Recomendaciones**: veo alertas con prioridad (por ejemplo, un precio por debajo del costo).
- [ ] Marco una como «resuelta» y otra la pospongo 7 días: no vuelven a aparecer hasta que toca.
- [ ] En **Reposición** solo me sugiere productos que se vendieron, y puedo crear la orden de compra.

## 10. Activar el inventario por sucursal (solo en base de prueba)

- [ ] Antes de activar, anoto cuántos productos y equipos hay y el stock de 2 productos.
- [ ] En **Más operaciones → Sucursales y traslados** abro la activación: me avisa que guarda un respaldo y pide escribir **ACTIVAR**.
- [ ] Si escribo otra cosa, no activa.
- [ ] Activo y veo la sucursal principal con todo el inventario.
- [ ] Después de activar, el stock de esos 2 productos es el mismo que antes.
- [ ] Hago una venta, y el stock baja en la sucursal de esa terminal.
- [ ] Creo un producto nuevo **con existencia inicial** y lo vendo sin errores.
- [ ] Hago un traslado entre dos sucursales y los saldos cuadran.
- [ ] Una terminal **sin sucursal asignada** no puede vender (me dice que le falta sucursal).
- [ ] Encuentro en la carpeta de respaldos un archivo `velo_pre_sucursales_...` creado al activar.

## 11. Si algo sale mal

No sigas probando sobre esa base. Anota:
- Qué hacías y qué esperabas.
- El mensaje exacto que apareció (captura).
- La hora, para buscarlo en el registro.

## Resultado

- [ ] **Aprobado:** todos los puntos obligatorios pasan.
- [ ] **No aprobado:** falló ______________________________________________

Firma: ____________
