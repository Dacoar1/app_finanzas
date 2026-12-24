# Especificación de Requisitos Funcionales (ERF)
**Proyecto:** Plataforma Unificada de Seguimiento de Inversiones Personales  
**Versión:** 1.0 (Especificación cerrada)  
**Divisa base:** EUR (€)

---

## 1. Objetivo del Proyecto
Desarrollar una plataforma personal (Web + PWA en iPhone) para centralizar, monitorizar y analizar todas las inversiones repartidas en distintos brókers y plataformas en un único lugar, con valoración actualizada de los activos, cálculo fiscal/contable riguroso (FIFO) y **sin comprometer la seguridad bancaria** (sin almacenamiento de credenciales de acceso a los brókers ni permisos de escritura).

## 2. Alcance y Plataformas Incluidas
El sistema da soporte inicial a tres plataformas con distintos métodos de entrada de datos y se centra **exclusivamente en activos invertidos** (el efectivo o saldos en cuentas remuneradas quedan fuera del alcance en v1):

| Plataforma | Tipos de Activo | Método de Entrada Principal | Frecuencia de Cotización |
| :--- | :--- | :--- | :--- |
| **MyInvestor** | Fondos de inversión | Automático (lectura del cuerpo de correos) + Manual | Diaria (Valor Liquidativo / NAV, habitual T+1/T+2) |
| **Crypto.com** | Criptomonedas (traspasos promocionales CRO → BTC y compras directas) | Automático (lectura de correos) + Manual | Tiempo real (caché 1 min) |
| **Trade Republic** | ETFs/ETCs (ej. aportación mensual oro) y Acciones | Manual (con plantillas recurrentes y recordatorios) | Tiempo real / Diferido (caché 5 min) |

---

## 3. Requisitos Funcionales

### RF-01: Libro de Movimientos Unificado (*Ledger*) y Modelo Contable
* El sistema se basa en un **registro histórico inmutable/editable de transacciones** como única fuente de verdad (no en saldos estáticos).
* **Tipos de operaciones soportados en v1:**
  * `Compra / Suscripción` (`buy`)
  * `Venta / Reembolso` (`sell`)
  * `Traspaso` (`transfer` — entre fondos de inversión)
  * `Recompensa / Aportación promocional` (`reward` — ej. traspasos CRO → BTC en Crypto.com)
  * `Posición inicial` (`initial_position` — saldo y coste medio a fecha de corte para onboarding híbrido)
  * `Dividendo` (`dividend` — importe bruto, retención/impuestos e importe neto en EUR)
  * `Split / Contrasplit` (`split` — ajuste de factor de participaciones sin alterar el coste base total)
* **Campos mínimos por transacción:** plataforma, activo (referencia al catálogo con ISIN/Ticker), tipo de operación, fecha de operación, fecha valor (opcional), cantidad/participaciones, precio unitario, importe bruto/neto, comisiones/gastos, divisa original y tipo de cambio aplicado a EUR, valor de mercado de referencia en EUR (para recompensas promocionales), metadatos de origen (ej. cantidad de CRO vendida), origen del dato (`email` o `manual`), identificador externo único (`external_id`), estado de revisión (`reviewed`, `auto_unreviewed`) y banderas de control (`is_manual_override`, `is_deleted`).
* **Reglas contables y fiscales (criterio España / IRPF):**
  * **Método FIFO:** Todas las ventas y reembolsos consumen lotes por estricto orden cronológico (*First-In, First-Out*) para calcular las plusvalías/minusvalías realizadas y el coste base de las participaciones restantes.
  * **Traspasos entre fondos (MyInvestor):** Arrastre fiscal de lotes FIFO; las participaciones traspasadas transfieren proporcionalmente las fechas de adquisición y los costes base originales del fondo de origen al fondo de destino sin generar plusvalía realizada.
  * **Comisiones y gastos:** En compras/suscripciones se **suman** al coste de adquisición (capital invertido); en ventas/reembolsos se **restan** del importe neto percibido (reduciendo la ganancia realizada).
  * **Inicialización híbrida de la cartera:** Se soporta carga retroactiva (*backfill*) automática de correos históricos de MyInvestor y Crypto.com combinada con carga manual de histórico o registro de `Posición inicial` en Trade Republic (o cualquier otro activo).

### RF-02: Edición Manual Total y Protección contra Sobrescritura/Reimportación
* El usuario puede **crear, editar o eliminar manualmente cualquier registro**, independientemente de si fue introducido a mano o capturado automáticamente por correo.
* **Protección al editar:** Cualquier registro procedente de correo que sea editado manualmente queda marcado con `is_manual_override = true` para que futuras sincronizaciones nunca sobrescriban los cambios del usuario.
* **Protección al eliminar:** La eliminación de registros capturados por correo se gestiona mediante **borrado lógico (*soft-delete*) / registro de `external_id` descartado** (`is_deleted = true`), garantizando que un *backfill* o sincronización posterior no vuelva a duplicar ni reimportar un movimiento borrado voluntariamente (permitiendo restaurarlo manualmente si el usuario lo desea).

### RF-03: Ingesta Automática de MyInvestor (vía Correo)
* Procesa automáticamente los correos de confirmación procedentes de `notificaciones@myinvestor.es` (asunto `CONFIRMACIÓN DE OPERACIÓN DE VALORES`).
* **Formato de origen:** Todos los datos de la operación figuran en el **cuerpo del correo (texto/HTML)**, sin PDF adjunto.
* Datos a extraer del cuerpo:
  * Código **ISIN** del fondo.
  * Tipo de operación (ej. `SUSCRIPCION I.I.C.`, reembolsos o traspasos).
  * **Referencia de Operación** (usada como `external_id` anti-duplicados).
  * Fecha de operación y fecha valor.
  * Número de títulos/participaciones, precio bruto (con precisión mínima de 4 decimales), importe neto y comisiones/gastos.
* **Caso límite — Traspasos en dos correos:** Si un traspaso genera correos independientes (reembolso por traspaso en origen + suscripción por traspaso en destino), las operaciones se derivan a la bandeja de **Pendientes / Revisión** (salvo coincidencia unívoca automática) para emparejar origen y destino y conservar el arrastre exacto de lotes FIFO.

### RF-04: Ingesta Automática de Crypto.com (vía Correo)
* Procesa automáticamente los correos de confirmación de venta/conversión (ej. asunto `CRO sell request confirmed`, línea `You have sold <cantidad> CRO for <cantidad> BTC.`).
* **Tratamiento de la pata CRO:** El ledger registra únicamente la **entrada neta del activo recibido (BTC)** sin exigir saldo previo de CRO en cartera; el activo y la cantidad de CRO vendida se almacenan como metadatos de origen de la operación. Adicionalmente, la app permite registrar compras directas/manuales en EUR de cualquier criptomoneda en Crypto.com.
* **Criterio de valoración promocional (doble registro):**
  * **Coste de bolsillo = `0 €`** (refleja que no ha salido dinero real del bolsillo del usuario; todo el valor cuenta como ganancia sobre capital aportado).
  * **Valor de mercado de referencia (EUR):** Se consulta y almacena el precio histórico de mercado en EUR en la fecha/hora de la conversión como referencia fiscal e informativa.
* **Compatibilidad con correos reenviados:** Como los correos de MyInvestor y Crypto.com llegan originalmente a dos cuentas distintas y se reenvían a un buzón Gmail dedicado, el sistema detecta la plataforma por asunto/cuerpo (no solo por `From:`), extrae la fecha original del bloque reenviado cuando existe y usa una clave anti-duplicados determinista inmune al reenvío (`Referencia de Operación` en MyInvestor; clave determinista de fecha + cantidades en Crypto.com).

### RF-05: Flujo de Consolidación de Correos y Bandeja de Pendientes / Errores
* **Consolidación directa en casos válidos:** Si un correo se parsea al 100 % sin ambigüedad y su `external_id` no existe ni está descartado, se consolida directamente en el ledger marcado con la etiqueta `Auto / Sin revisar` (para revisión opcional por parte del usuario).
* **Bandeja de `Pendientes / Errores`:** Solo se detienen aquí los correos que no puedan parsearse (ej. cambio de plantilla del bróker), activos nuevos sin mapeo completo o movimientos que requieran emparejamiento/confirmación manual (ej. traspasos entre fondos).
* **Notificaciones:** En v1, los avisos de pendientes o errores de ingesta se muestran **únicamente de forma visual dentro de la aplicación** (badge/contador en la bandeja), sin notificaciones externas por email ni mensajería.

### RF-06: Entrada Manual y Plantillas Recurrentes (Trade Republic y General)
* Formulario ágil para registrar operaciones manuales de acciones, ETFs/ETCs, fondos, criptomonedas, dividendos, splits o posiciones iniciales.
* **Plantillas recurrentes (1 clic):** Permite guardar configuraciones predefinidas (por ejemplo, la aportación mensual al ETF/ETC de oro en Trade Republic) que rellenan automáticamente plataforma, activo, tipo de operación e importe habitual, dejando al usuario solo el ajuste del precio y participaciones reales.
* **Recordatorio en Dashboard:** Cada plantilla puede tener un día habitual del mes configurado para mostrar un **aviso visual opcional en el Dashboard** cuando toque registrar la aportación (sin crear la transacción automáticamente hasta que el usuario introduzca los datos reales).

### RF-07: Catálogo de Activos y Actualización de Cotizaciones
* **Catálogo configurable de activos:** Cada activo se registra con `ISIN` (cuando aplique), nombre, clase de activo (`Fondo`, `ETF/ETC`, `Acción`, `Cripto`), divisa de cotización y el identificador/ticker de su fuente de precios (ej. ticker de Yahoo Finance con sufijo de bolsa como `.DE` o `.MC`, código Morningstar/FT o ID CoinGecko/Binance).
* **Frecuencia y fuentes:**
  * **Criptomonedas:** Tiempo real bajo demanda con caché de 1 minuto (EUR).
  * **Acciones y ETFs/ETCs:** Tiempo real o diferido (caché de 5 minutos) con conversión automática a EUR mediante tipo de cambio FX si cotizan en otra divisa (ej. USD).
  * **Fondos de inversión:** Consulta diaria automática del último valor liquidativo (NAV) por ISIN, contemplando el retraso habitual de publicación (T+1 / T+2).
* **Resiliencia ante fallos de APIs:** Si una fuente externa falla o no responde, el sistema conserva el último precio conocido, muestra un **indicador visual de antigüedad de la cotización** y permite al usuario introducir un **precio manual de respaldo**.

### RF-08: Panel de Control (*Dashboard*), Métricas y Exportación
* **Resumen global:**
  * Valor total actual de la cartera (€).
  * Capital total invertido de bolsillo (€).
  * Ganancia/pérdida latente en euros (€) y porcentaje (%).
  * Ganancia/pérdida realizada acumulada (€) calculada bajo FIFO.
  * Dividendos acumulados (netos y brutos en EUR).
  * **Rentabilidad anualizada ponderada por dinero (XIRR / TIR)**, clave para aportaciones periódicas (DCA).
* **Desglose:** Visualización agrupada por plataforma (MyInvestor, Trade Republic, Crypto.com), por clase de activo (Fondos, ETFs/ETCs, Acciones, Cripto) y por activo individual (con vista de lotes FIFO abiertos).
* **Evolución temporal:** Gráfico histórico del valor de la cartera frente al capital aportado, **reconstruido hacia atrás** mediante series históricas diarias de mercado y completado hacia adelante con *snapshots* diarios automáticos.
* **Modo privacidad:** Interruptor rápido en la cabecera (icono de ojo) para ocultar/difuminar todos los importes en euros al consultar la app en público.
* **Exportación de datos:** Botón en la interfaz para exportar el ledger completo y el resumen de operaciones/plusvalías en formatos **CSV** y **JSON**.

---

## 4. Requisitos de Seguridad, Acceso y Privacidad
* **Cero acceso bancario:** La aplicación nunca solicitará ni almacenará usuarios, contraseñas ni tokens de acceso a MyInvestor, Trade Republic o Crypto.com.
* **Aislamiento del correo:** La lectura de correos se limita estrictamente a los correos filtrados de MyInvestor y Crypto.com desde un script del propio usuario, sin otorgar acceso general al servidor sobre el buzón personal.
* **Acceso de usuario único (sin registro público):**
  * Autenticación mediante contraseña hasheada con **Argon2** y sesión persistente en cookie `HttpOnly` + `Secure` (renovable, compatible con autorrelleno mediante **FaceID / Llavero de iCloud** en iPhone PWA).
  * Protección contra fuerza bruta (bloqueo temporal tras intentos fallidos consecutivos).

---

## 5. Decisiones Cerradas de Definición (Resumen v1)
* [x] **Valoración cripto promocional (CRO → BTC):** Coste de bolsillo `0 €` + almacenamiento del valor de mercado en EUR en la fecha de conversión como referencia fiscal/informativa. Solo se registra la entrada neta de BTC (CRO vendido como metadato, sin requerir saldo previo de CRO).
* [x] **Carga de histórico previo:** Enfoque híbrido (*backfill* automático de correos históricos de MyInvestor y Crypto.com + histórico manual o `Posición inicial` en Trade Republic y otros activos).
* [x] **Saldos en efectivo / liquidez:** Excluidos en v1 (solo activos invertidos).
* [x] **Criterio contable y fiscal:** FIFO con arrastre de lotes (coste y fecha original) en traspasos de fondos de MyInvestor; soporte para dividendos y splits manuales; comisiones sumadas al coste en compra y restadas del neto en venta.
* [x] **Flujo de ingesta de correos:** Consolidación directa si el parseo es 100 % válido (`Auto / Sin revisar`) + bandeja de `Pendientes / Errores` solo ante fallos de parseo o necesidad de confirmación (ej. traspasos), con aviso visual únicamente in-app.
* [x] **Formato de correos MyInvestor:** Cuerpo de correo texto/HTML sin PDF adjunto.
* [x] **Autenticación y privacidad:** Contraseña (Argon2) + cookie `HttpOnly` persistente (FaceID vía Llavero iCloud) + protección anti fuerza bruta + modo privacidad.
