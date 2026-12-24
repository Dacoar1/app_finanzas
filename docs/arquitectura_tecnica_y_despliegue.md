# Arquitectura Técnica y Guía de Despliegue (Coste 0 €)
**Proyecto:** Plataforma Unificada de Seguimiento de Inversiones Personales (`app_finanzas`)  
**Versión:** 1.0 (Arquitectura cerrada)  
**Infraestructura:** Google Cloud Compute Engine (`e2-micro` en `us-east1-b`) + Docker Compose Multi-App  
**Acceso:** Navegador Web + PWA en iPhone (HTTPS automático vía Caddy + DuckDNS)

---

## 1. Entorno Local y Cloud Preconfigurado
Contexto ya preparado en el equipo del propietario que condiciona el flujo de desarrollo y despliegue:
* **Repositorio GitHub:** `https://github.com/Dacoar1/app_finanzas.git`
* **Entorno de desarrollo local:** Windows con **Docker Desktop** instalado y funcionando sobre **WSL 2**.
* **Google Cloud CLI (`gcloud`):** Instalado y autenticado contra el proyecto **`servidor-personal-dca`** (región **`us-east1`**, zona **`us-east1-b`**).
* **Objetivo de infraestructura compartida:** Alojar `app_finanzas` y futuras aplicaciones personales en la **misma VM `e2-micro`** utilizando **Caddy** como reverse proxy multi-app, manteniendo un **coste real de 0 €** mediante la capa *Always Free* de Google Cloud combinada con los **10 $/mes de créditos de Google AI Pro**.

---

## 2. Stack Tecnológico Definitivo (Optimizado para 1 GB de RAM Multi-App)
Al compartir 1 GB de RAM entre varias apps personales, se prioriza el mínimo consumo de memoria y la máxima simplicidad operativa:

* **Proxy Inverso Multi-App y HTTPS:** **Caddy** en un stack independiente (`/srv/proxy`), conectado a una red Docker externa compartida (`proxy_net`). Gestiona automáticamente los certificados SSL (Let's Encrypt) y enruta cada subdominio a su contenedor correspondiente (~20–30 MB RAM).
* **Dominios (Coste 0 €):** **DuckDNS** con **un subdominio por app** (hasta 5 gratuitos por cuenta, ej. `finanzas-dca.duckdns.org`, `otraapp-dca.duckdns.org`). Esto aísla completamente cookies, sesiones, `manifest.json` y *Service Workers* para instalar múltiples PWAs independientes en iPhone.
* **Frontend (Web + PWA):** **React + Vite + TypeScript + Tailwind CSS**. Se compila a archivos estáticos ligeros (cero consumo de Node.js en producción), con `manifest.json` y *Service Worker* para instalación nativa como PWA en iOS.
* **Backend + Scheduler + Servidor de Estáticos:** **Python 3.11+ (FastAPI)** en contenedor único (`python:3.11-slim`) que sirve tanto la API REST (`/api/*`) como los archivos estáticos compilados del Frontend (evitando acoplar volúmenes de cada app al contenedor de Caddy). Incluye:
  * Motor contable **FIFO** con soporte de arrastre de lotes en traspasos de fondos, cálculo de **XIRR/TIR**, plusvalías realizadas/latentes, dividendos y splits.
  * API CRUD del *ledger* con protección `is_manual_override` y borrado lógico (`is_deleted` / tombstone de `external_id`).
  * Webhook `/api/ingest/email` + parsers para el cuerpo de correo (texto/HTML) de MyInvestor y Crypto.com + cola de `Pendientes / Errores`.
  * Planificador integrado (`APScheduler`): actualización diaria de NAV de fondos (ISIN), generación de *snapshots* diarios del valor de cartera y backup diario automático a Google Cloud Storage.
  * Caché en memoria/SQLite de cotizaciones (1 min cripto, 5 min acciones/ETFs, serie histórica diaria para reconstrucción del gráfico).
* **Base de Datos:** **SQLite en modo WAL** almacenada en volumen persistente de Docker (~0 MB de overhead de motor DB; consistencia concurrente lectura/escritura y backups de un único archivo).
* **Autenticación y Seguridad:** Usuario único sin registro público. Contraseña hasheada con **Argon2**, sesión persistente en cookie `HttpOnly` + `Secure` + `SameSite=Lax` (compatible con autorrelleno FaceID vía Llavero de iCloud en iPhone), *rate limiting* anti fuerza bruta y token secreto dedicado (`X-Ingest-Token`) para el webhook de correos.
* **CI/CD (Compilación fuera de la VM):** **GitHub Actions → GitHub Container Registry (GHCR)**. El build multi-etapa (compilación de React/Vite + empaquetado Python) se ejecuta gratis en los runners de GitHub (7 GB RAM) para no saturar el 1 GB de RAM de la `e2-micro`. En la VM solo se hace `docker compose pull && docker compose up -d`.
* **Backups Automáticos (Coste 0 €):** Copia consistente diaria de SQLite (`sqlite3 .backup` + compresión `gzip`) subida a un bucket privado de **Google Cloud Storage** en `us-east1` (5 GB gratuitos en *Always Free*, con política de retención de 30 días), complementada con exportación manual CSV/JSON desde la UI.

---

## 3. Diagrama de Servicios Multi-App en la VM

```text
                [iPhone (PWAs) / Navegador PC]
                               │ (HTTPS - Puerto 443)
        ┌──────────────────────┴──────────────────────┐
        │ finanzas-dca.duckdns.org                    │ otraapp-dca.duckdns.org
        ▼                                             ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Google Cloud VM: servidor-personal-dca (e2-micro · us-east1-b)            │
│  1 GB RAM + 2 GB Swap · Red Docker externa compartida: `proxy_net`         │
│                                                                            │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ Stack /srv/proxy : Contenedor Caddy (Reverse Proxy + SSL Let's Enc.) │  │
│  └──────────────────┬─────────────────────────────┬─────────────────────┘  │
│                     │ proxy_net                   │ proxy_net              │
│                     ▼                             ▼                        │
│  ┌────────────────────────────────────┐   ┌─────────────────────────────┐  │
│  │ Stack /srv/apps/app_finanzas       │   │ Stack /srv/apps/futura_app  │  │
│  │ Contenedor único (desde GHCR):     │   │ (Aislado e independiente)   │  │
│  │ • Frontend estático (React + PWA)  │   └─────────────────────────────┘  │
│  │ • Backend API (FastAPI + FIFO/XIRR)│                                    │
│  │ • Webhook /api/ingest/email        │                                    │
│  │ • APScheduler (NAV, snapshots,     │                                    │
│  │   backup diario a GCS)             │                                    │
│  └─────────────────┬──────────────────┘                                    │
│                    │                                                       │
│                    ▼                                                       │
│        [Volumen Persistente SQLite (WAL)]                                  │
└────────────────────┬────────────────────────────────────▲──────────────────┘
                     │ Backup diario gzip (0 €)           │ POST JSON (Token)
                     ▼                                    │ (Solo texto/HTML)
      [Google Cloud Storage Bucket]           [Google Apps Script (Gmail)]
      (us-east1 · 5 GB Always Free)           • Filtra MyInvestor y Crypto.com
      (Retención 30 días)                     • Incluye función de backfill
```

---

## 4. Estructura de Carpetas en la VM (Aislamiento Multi-App)

```text
/srv/
├── proxy/
│   ├── docker-compose.yml      # Solo Caddy conectado a la red externa `proxy_net`
│   └── Caddyfile               # 3 líneas por cada app (subdominio -> reverse_proxy contenedor:puerto)
└── apps/
    ├── app_finanzas/
    │   ├── docker-compose.yml  # Imagen desde ghcr.io/dacoar1/app_finanzas:latest + volumen SQLite
    │   └── .env                # Secretos (hash admin, JWT secret, ingest token, bucket GCS)
    └── futura_app_2/
        └── docker-compose.yml  # Totalmente independiente; reiniciar una app no afecta al resto
```

Ejemplo de `Caddyfile` multi-app:
```caddyfile
finanzas-dca.duckdns.org {
    reverse_proxy app_finanzas:8000
}

# Futura app personal:
# otraapp-dca.duckdns.org {
#     reverse_proxy otra_app:8000
# }
```

---

## 5. Flujos de Datos Clave
1. **Ingesta segura de correos mediante buzón Gmail dedicado (sin PDF):**
   * Al llegar MyInvestor y Crypto.com a dos cuentas personales separadas, cada cuenta personal únicamente tiene un **filtro de reenvío automático** (solo para `CONFIRMACIÓN DE OPERACIÓN DE VALORES` y `CRO sell request confirmed`) hacia un **buzón Gmail dedicado** exclusivo para notificaciones.
   * Un único *Google Apps Script* en ese buzón dedicado revisa periódicamente (ej. cada 15 min) los correos no etiquetados aún como `app_finanzas/procesado`, extrae metadatos y el **cuerpo del correo (texto/HTML)** —MyInvestor envía todos los datos en el cuerpo con punto decimal, sin PDF adjunto— y realiza un `POST` JSON autenticado con `X-Ingest-Token` a `https://finanzas-dca.duckdns.org/api/ingest/email`.
   * Incluye una función manual de **`backfill`** ejecutable por lotes tras reenviar correos históricos al buzón dedicado.
   * El backend detecta la plataforma por asunto/cuerpo (soportando correos reenviados `Fwd:`/`RV:`), extrae la fecha original del bloque reenviado cuando aplica y construye un `external_id` inmune al reenvío (`Referencia Operación` en MyInvestor; clave determinista en Crypto.com).
   * Si el parseo es 100 % válido, la operación entra directamente en el ledger marcada como `Auto / Sin revisar`. Si falla el parseo o requiere emparejamiento (ej. traspasos en dos correos), entra en la bandeja de `Pendientes / Errores` (visible con badge in-app).
2. **Protección contra sobrescritura y reimportación:**
   * Cada registro guarda su `external_id` (`Referencia de Operación` en MyInvestor o `Message-ID` en Crypto.com).
   * Editar un registro fija `is_manual_override = true` (nunca se sobrescribe).
   * Borrar un registro de correo aplica borrado lógico (`is_deleted = true`) conservando el `external_id` como *tombstone* para que futuros *backfills* no lo reimporten.
3. **Cotizaciones, reconstrucción histórica y fallback:**
   * **Cripto:** Consulta bajo demanda con caché de 1 min (CoinGecko / Binance) + precio histórico en fecha de conversión para valorar la referencia fiscal de traspasos promocionales CRO → BTC.
   * **Acciones y ETFs/ETCs:** Consulta bajo demanda con caché de 5 min (Yahoo Finance usando el ticker configurado en el catálogo de activos) + conversión FX automática a EUR.
   * **Fondos (MyInvestor):** Consulta programada 1 vez al día por código ISIN (Morningstar / Financial Times) almacenada en histórico local.
   * **Reconstrucción del gráfico histórico:** Al cargar histórico previo, se descargan series diarias históricas de mercado para cada activo y se combinan con los *snapshots* diarios generados por `APScheduler`.
   * **Fallback:** Ante error de una API externa, se mantiene el último precio conocido con indicador visual de antigüedad y soporte para precio manual de respaldo.
4. **Pipeline de Despliegue (GitHub Actions → GHCR → VM):**
   * Al hacer `git push` a `main` en `https://github.com/Dacoar1/app_finanzas.git`, GitHub Actions ejecuta los tests (backend + frontend), construye la imagen Docker multi-etapa (Node para compilar Vite → Python slim final) y la publica en `ghcr.io/dacoar1/app_finanzas:latest`.
   * En la VM (manual por SSH o automatizado vía webhook/SSH desde Actions), `docker compose pull && docker compose up -d` actualiza `app_finanzas` en segundos sin tocar el resto de apps.

---

## 6. Guía de Infraestructura y Coste 0 € en Google Cloud (`servidor-personal-dca`)

Con la suscripción **Google AI Pro** (**10 $/mes en créditos de Google Cloud**) combinada con la capa *Always Free*, el coste mensual estimado es de **~3,65 $/mes** (solo por la IPv4 pública adjunta a la VM), cubierto íntegramente por los créditos mensuales (sobrando ~6,35 $/mes).

### Paso 1: Verificar créditos y presupuesto de seguridad
1. Confirmar en [me.developers.google.com/benefits](https://me.developers.google.com/benefits) que los **10 $/mes de créditos de Google Cloud** están vinculados a la cuenta de facturación del proyecto `servidor-personal-dca`.
2. En **Google Cloud Console → Facturación → Presupuestos y alertas**, crear un presupuesto de **6 $/mes** con alertas al **50 % (3 $)**, **80 % (4,80 $)** y **100 % (6 $)**.

### Paso 2: Crear la VM `e2-micro` (Always Free) vía `gcloud`
Dado que `gcloud` ya está autenticado en `servidor-personal-dca` (`us-east1` / `us-east1-b`), se puede crear la instancia directamente con los parámetros exactos de la capa *Always Free*:
* **Región/Zona:** `us-east1-b` (obligatorio EE. UU. para *Always Free*).
* **Máquina:** `e2-micro` (2 vCPU compartidas, 1 GB RAM).
* **Disco:** **30 GB** tipo **`pd-standard`** (*Standard persistent disk*, nunca *Balanced*).
* **Red:** Nivel **`STANDARD`** (200 GB/mes de salida gratis).
* **Firewall:** Etiquetas `http-server` y `https-server` (puertos 80 y 443 abiertos para Caddy).
* **Nota sobre IPv4:** Reservar una IPv4 externa estática *adjunta* a la VM cuesta exactamente lo mismo que una efímera (~3,65 $/mes, cubierto por tus 10 $ de crédito) y evita que cambie la IP si reinicias la VM. *(Importante: nunca dejar una IP estática sin adjuntar a una VM, ya que las IPs sin usar cuestan el doble).*

```bash
# Reservar IP estática en us-east1 (opcional, recomendada para no depender de IP dinámica)
gcloud compute addresses create vm-personal-ip \
  --project=servidor-personal-dca \
  --region=us-east1 \
  --network-tier=STANDARD

# Crear VM Always Free
gcloud compute instances create vm-personal \
  --project=servidor-personal-dca \
  --zone=us-east1-b \
  --machine-type=e2-micro \
  --image-family=debian-12 \
  --image-project=debian-cloud \
  --boot-disk-size=30GB \
  --boot-disk-type=pd-standard \
  --network-tier=STANDARD \
  --address=vm-personal-ip \
  --tags=http-server,https-server \
  --scopes=https://www.googleapis.com/auth/devstorage.read_write
```
*(El scope `devstorage.read_write` o una Service Account dedicada con permisos limitados solo al bucket de backups permite subir las copias diarias de SQLite a GCS sin guardar claves JSON estáticas en disco).*

### Paso 3: Crear el Bucket Privado de Backups en GCS (Always Free: 5 GB en `us-east1`)
```bash
gcloud storage buckets create gs://servidor-personal-dca-backups \
  --project=servidor-personal-dca \
  --location=us-east1 \
  --default-storage-class=STANDARD \
  --uniform-bucket-level-access
```
* Configurar una regla de **Lifecycle** en el bucket para eliminar automáticamente copias con más de **30 días** de antigüedad (manteniendo el uso muy por debajo de los 5 GB gratuitos).

### Paso 4: Preparar la VM (Swap 2 GB + Docker + Red `proxy_net`)
Conectado por SSH (`gcloud compute ssh vm-personal --zone=us-east1-b`):
```bash
# 1. Crear Swap de 2 GB como red de seguridad para 1 GB de RAM
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 2. Instalar Docker Engine + Docker Compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER

# 3. Crear red compartida para Caddy y futuras apps
docker network create proxy_net
```

### Paso 5: Configurar DuckDNS y arrancar Caddy (`/srv/proxy`)
1. Crear el subdominio gratuito en [duckdns.org](https://www.duckdns.org) (ej. `finanzas-dca.duckdns.org`) apuntando a la IP pública `vm-personal-ip`.
2. Levantar `/srv/proxy/docker-compose.yml` con Caddy montando el `Caddyfile` y los volúmenes `caddy_data` / `caddy_config`. Caddy emitirá y renovará automáticamente el certificado HTTPS para que Safari en iPhone permita instalar `app_finanzas` como PWA.
