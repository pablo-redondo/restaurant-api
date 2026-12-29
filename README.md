# Restaurant API

API REST para la gestión de reservas de un restaurante: autenticación de usuarios, disponibilidad de mesas, reservas y reseñas. Construida con **Node.js + Express + TypeScript** sobre **PostgreSQL**.

[![CI](https://github.com/pablo-redondo/restaurant-api/actions/workflows/ci.yml/badge.svg)](https://github.com/pablo-redondo/restaurant-api/actions/workflows/ci.yml)

## Índice

- [Stack técnico](#stack-técnico)
- [Arquitectura y decisiones de diseño](#arquitectura-y-decisiones-de-diseño)
- [Cómo lo hice](#cómo-lo-hice)
- [Modelo de datos](#modelo-de-datos)
- [Endpoints](#endpoints)
- [Puesta en marcha](#puesta-en-marcha)
- [Testing](#testing)
- [Documentación OpenAPI](#documentación-openapi)

## Stack técnico

| Capa | Tecnología |
|---|---|
| Runtime | Node.js 20, TypeScript |
| Framework HTTP | Express 5 |
| Base de datos | PostgreSQL (driver `pg`, pool de conexiones) |
| Autenticación | JWT (`jsonwebtoken`) + `bcryptjs` |
| Validación | `express-validator` |
| Seguridad | `helmet`, `cors`, `express-rate-limit` |
| Documentación | OpenAPI 3.0 (`swagger-ui-express`) |
| Testing | Jest + Supertest, con la base de datos simulada y también contra un PostgreSQL real |
| CI/CD | GitHub Actions (lint + typecheck + tests en cada push/PR) |
| Contenedores | Docker multi-stage + Docker Compose (API + PostgreSQL) |

## Arquitectura y decisiones de diseño

- **Manejo de errores centralizado**: un middleware de error único (`errorHandler`) traduce excepciones de negocio (`AppError`) y códigos de error nativos de Postgres (`23505` duplicado, `23503` FK inválida) a respuestas HTTP consistentes, evitando `try/catch` repetido en cada controlador (patrón `asyncHandler`).
- **Rate limiting diferenciado**: límite estricto (10 req/15min) solo en los endpoints sensibles a fuerza bruta — `POST /auth/register`, `POST /auth/login`, `PATCH /auth/password` — y límite más permisivo en el resto de `/api` (100 req/min). `GET /auth/me` usa el límite general, no el estricto: la web lo llama en cada carga con sesión activa y no debería agotar el cupo de los intentos de login.
- **`trust proxy` configurado para un único salto** (`app.set('trust proxy', 1)`), acorde a que Fly Proxy es el único reverse proxy entre el cliente y la app. Sin esto, `express-rate-limit` identificaría a todos los visitantes por la IP del proxy (compartiendo un solo cupo) en vez de por la IP real de cada cliente.
- **Cabeceras de seguridad** vía `helmet` y `CORS` configurable por entorno.
- **Pool de conexiones a Postgres** (`pg.Pool`) en vez de conexiones por request, con listeners de `connect`/`error` para observabilidad básica.
- **Health check** (`GET /health`) pensado para probes de liveness/readiness de un orquestador (Docker, Kubernetes, balanceadores).
- **Imagen Docker multi-stage**: build de TypeScript en una etapa, runtime final solo con `dist/` y dependencias de producción — imagen final más pequeña y sin toolchain de compilación.
- **Autorización por rol** (`customer` / `admin`) a nivel de middleware, no de controlador, para que las reglas de acceso sean explícitas en las rutas.

## Cómo lo hice

Dirigiendo a una IA, Claude, que por eso figura como coautor en los commits.

- **Lo que decidí yo.** Que las dobles reservas las impidiera la base de datos y no solo una comprobación previa, que los permisos se leyeran en las rutas y que solo pudiera opinar quien tuvo una reserva confirmada.
- **Lo que hizo la IA.** Proponer soluciones y escribir la mayor parte del código.
- **Cómo lo comprobé.** Reviso cada cambio: si no entiendo por qué está una línea, no se sube. Los [tests](#testing) se centran en lo que puede salir mal, y las reservas simultáneas se prueban contra un PostgreSQL de verdad: de ocho a la vez, solo entra una.

## Modelo de datos

```
users                tables               reservations              reviews
─────                ──────               ────────────              ───────
id PK                id PK                id PK                     id PK
name                 number (unique)      user_id FK → users        user_id FK → users
email (unique)       capacity             table_id FK → tables      reservation_id FK → reservations (unique)
password (hash)      location             date                      rating (1-5)
role                 is_active            time                      comment
created_at                                guests                    created_at
                                           status                    
                                           notes                     
                                           created_at                
                                           UNIQUE(table_id, date, time)
                                             si no está cancelada
```

- `reservations.status`: `pending` → `confirmed` → `cancelled`. Un cliente solo puede cancelar la suya; confirmar es cosa de un administrador.
- Un índice único parcial sobre `(table_id, date, time)` impide que dos reservas activas compartan mesa y hora, aunque las dos peticiones lleguen a la vez y pasen la comprobación previa. Las canceladas no cuentan, así que la mesa vuelve a quedar libre.
- Solo se puede reservar en horario de apertura y en el futuro (hora de Madrid). El horario está en [`src/utils/horario.ts`](./src/utils/horario.ts) y debe coincidir con `src/lib/horario.ts` de restaurant-web.
- Una reseña solo puede crearse sobre una reserva propia y **confirmada**, y como máximo una por reserva (`reservation_id` es `UNIQUE`).

Esquema completo en [`src/db/schema.sql`](./src/db/schema.sql). Los cambios sobre una base de datos que ya existe van en [`src/db/migrations`](./src/db/migrations) y se aplican con `npm run migrate`. En Fly.io se lanzan antes de publicar cada versión: si una falla, sigue la anterior.

## Endpoints

Base URL: `/api`. Los endpoints marcados con 🔒 requieren `Authorization: Bearer <token>`; 🔒👑 requieren además rol `admin`.

### Auth

| Método | Ruta | Descripción | Body | Respuesta |
|---|---|---|---|---|
| POST | `/auth/register` | Registra un usuario nuevo | `{ name, email, password }` | `201 { user, token }` |
| POST | `/auth/login` | Inicia sesión | `{ email, password }` | `200 { user, token }` |
| GET 🔒 | `/auth/me` | Datos del usuario autenticado | — | `200 { user }` |
| PATCH 🔒 | `/auth/password` | Cambia la contraseña propia | `{ current_password, new_password }` | `200 { message }` |

### Mesas

| Método | Ruta | Descripción | Body / Query | Respuesta |
|---|---|---|---|---|
| GET | `/tables` | Lista mesas, con filtro de disponibilidad | Query: `date?, time?, guests?, location?, includeInactive?` | `200 { tables[], total }` |
| POST 🔒👑 | `/tables` | Crea una mesa | `{ number, capacity, location? }` | `201 { table }` |
| PATCH 🔒👑 | `/tables/:id` | Actualiza una mesa | `{ capacity?, location?, is_active? }` | `200 { table }` |

`GET /tables` es pública y solo devuelve mesas activas. Con `includeInactive=true` y un token de administrador devuelve también las inactivas, para poder reactivarlas desde el panel. Para cualquier otra petición el parámetro se ignora, sin error, y también cuando se consulta disponibilidad con `date` y `time`: una mesa inactiva no se puede reservar.

### Reservas

| Método | Ruta | Descripción | Body / Query | Respuesta |
|---|---|---|---|---|
| POST 🔒 | `/reservations` | Crea una reserva (valida horario de apertura, capacidad y disponibilidad) | `{ table_id, date, time, guests, notes? }` | `201 { reservation }` |
| GET 🔒 | `/reservations/me` | Reservas del usuario autenticado | Query: `page?, limit?, status?` | `200 { reservations[], page }` |
| GET 🔒 | `/reservations/:id` | Detalle de una reserva (propia, o cualquiera si admin) | — | `200 { reservation }` |
| PATCH 🔒 | `/reservations/:id` | Cambia estado / notas. El cliente solo la suya y solo puede cancelarla; el admin, cualquiera | `{ status?, notes? }` | `200 { reservation }` |
| GET 🔒👑 | `/reservations` | Lista todas las reservas | Query: `page?, limit?, date?, status?` | `200 { reservations[], page }` |

### Reseñas

| Método | Ruta | Descripción | Body / Query | Respuesta |
|---|---|---|---|---|
| GET | `/reviews` | Lista reseñas públicas y rating medio | Query: `page?, limit?` | `200 { reviews[], average_rating, page }` |
| POST 🔒 | `/reviews` | Crea una reseña sobre una reserva propia confirmada | `{ reservation_id, rating, comment? }` | `201 { review }` |

### Otros

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Health check (uso en orquestadores/monitorización) |
| GET | `/api-docs` | Swagger UI (documentación interactiva OpenAPI) |

Errores comunes: `400` datos de negocio inválidos, `401` sin token / token inválido, `403` sin permiso, `404` recurso no encontrado, `409` conflicto (email duplicado, mesa ya reservada), `422` validación de entrada fallida.

## Puesta en marcha

### Opción A: Docker Compose (recomendado)

Levanta la API y PostgreSQL juntos, con el esquema aplicado automáticamente:

```bash
docker compose up --build
```

La API queda disponible en `http://localhost:3000` (health check en `/health`, docs en `/api-docs`).

### Opción B: entorno local

Requiere Node.js 20+ y una instancia de PostgreSQL accesible.

```bash
cp .env.example .env   # ajusta las variables si es necesario
npm install
npm run dev             # servidor con recarga en caliente (tsx watch)
```

Variables de entorno (`.env.example`):

```env
# Servidor
PORT=3000

# Base de datos
DB_HOST=localhost
DB_PORT=5432
DB_NAME=restaurant_db
DB_USER=postgres
DB_PASSWORD=postgres

# JWT — cambia esto por un secreto aleatorio en producción
JWT_SECRET=change_this_to_a_long_random_secret
```

Otros scripts:

```bash
npm run build      # compila TypeScript a dist/
npm start           # ejecuta el build compilado
npm run lint        # ESLint sobre src/
npm run migrate     # aplica las migraciones pendientes
```

### Cuenta de administrador

No viene ninguna de serie. Se crea con este comando, que también sirve para cambiarle la
contraseña:

```bash
ADMIN_EMAIL=admin@ejemplo.com ADMIN_PASSWORD='una-contraseña-larga' npm run create-admin
```

## Testing

```bash
npm test                  # con la base de datos simulada
DATABASE_URL=postgres://postgres:postgres@localhost:5432/restaurant_test \
  npm run test:integration  # contra PostgreSQL. Borra los datos: el nombre tiene que acabar en _test
npm run test:coverage     # con reporte de cobertura
```

La suite principal usa un mock del pool de PostgreSQL y se centra en la **lógica de negocio** más que en CRUDs triviales:

- Validación de capacidad de mesa al crear una reserva.
- Detección de conflictos de disponibilidad (doble reserva en la misma mesa/fecha/hora).
- Control de acceso por ownership (un cliente no puede ver/modificar reservas ajenas) y por rol (`admin`).
- Reglas de reseñas: solo sobre reservas propias confirmadas, sin duplicados.
- Mesas inactivas: solo las ve un administrador que las pide, nunca al consultar disponibilidad.
- Validación de entrada (formatos de fecha/hora, rangos, campos requeridos).

La de integración prueba lo que solo puede garantizar la base de datos: que de ocho reservas simultáneas de la misma mesa entra una, que una mesa cancelada se puede volver a reservar, y que una mesa desactivada sigue en el listado del administrador y desaparece del público.

CI (`.github/workflows/ci.yml`) ejecuta `lint`, `build` (typecheck) y las dos suites en cada push y pull request.

## Documentación OpenAPI

Especificación completa en [`swagger.yaml`](./swagger.yaml), servida de forma interactiva en `/api-docs` (Swagger UI) al levantar el servidor. Incluye esquemas de request/response, autenticación Bearer y ejemplos por endpoint.
