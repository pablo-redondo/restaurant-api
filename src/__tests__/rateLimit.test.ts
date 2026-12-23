// require() (no import) es intencional en este fichero: cada test necesita una instancia
// nueva del módulo tras jest.resetModules() para que el rate limiter arranque con el
// contador a cero, y un `import` estático se resolvería una sola vez al cargar el fichero.
/* eslint-disable @typescript-eslint/no-require-imports */
import bcrypt from 'bcryptjs'

// El resto de la suite corre con NODE_ENV=test y el rate limiter desactivado (ver
// middleware/rateLimit.ts). Aquí lo forzamos a activarse de verdad para comprobar que:
//   1. la app confía en el proxy de Fly para leer la IP real del cliente, y
//   2. GET /api/auth/me no comparte cupo con los intentos de login/registro.
// jest.resetModules() entre tests da una instancia nueva del limiter (contador a cero)
// y jest.mock('../db/pool') se mantiene entre resets porque afecta al registro de mocks,
// no a la caché de instancias.

jest.mock('../db/pool', () => ({ __esModule: true, default: { query: jest.fn() } }))

describe('Rate limiting detrás del proxy de Fly', () => {
  const ORIGINAL_ENV = process.env

  beforeEach(() => {
    jest.resetModules()
    process.env = { ...ORIGINAL_ENV, FORCE_RATE_LIMIT: '1' }
  })

  afterAll(() => {
    process.env = ORIGINAL_ENV
  })

  it('confía solo en el primer salto de proxy (Fly), no en cualquier proxy', () => {
    const app = require('../index').default
    // false/undefined (por defecto) ignoraría X-Forwarded-For y usaría siempre la IP
    // del socket, que detrás de Fly es la del propio proxy para todas las visitas.
    expect(app.get('trust proxy')).toBe(1)
  })

  it('no bloquea GET /api/auth/me aunque se superen las 10 peticiones del límite de login', async () => {
    const request = require('supertest')
    const app = require('../index').default
    const jwt = require('jsonwebtoken')
    const pool = require('../db/pool').default as { query: jest.Mock }

    pool.query.mockResolvedValue({
      rows: [{ id: 1, name: 'Ana', email: 'ana@example.com', role: 'customer', created_at: new Date() }],
      rowCount: 1,
    })

    const token = jwt.sign({ id: 1, role: 'customer' }, process.env.JWT_SECRET!, { expiresIn: '1h' })

    let lastStatus = 0
    for (let i = 0; i < 15; i++) {
      const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
      lastStatus = res.status
    }

    expect(lastStatus).toBe(200)
  })

  it('bloquea POST /api/auth/login tras 10 intentos fallidos de la misma IP', async () => {
    const request = require('supertest')
    const app = require('../index').default
    const pool = require('../db/pool').default as { query: jest.Mock }

    pool.query.mockResolvedValue({ rows: [], rowCount: 0 })

    let lastStatus = 0
    for (let i = 0; i < 11; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.5')
        .send({ email: 'ana@example.com', password: 'wrong-password' })
      lastStatus = res.status
    }

    expect(lastStatus).toBe(429)
  })

  it('cuenta los intentos de login por IP real del cliente, no por la IP compartida del proxy', async () => {
    const request = require('supertest')
    const app = require('../index').default
    const pool = require('../db/pool').default as { query: jest.Mock }

    pool.query.mockResolvedValue({ rows: [], rowCount: 0 })

    // Agota el cupo de un cliente.
    for (let i = 0; i < 10; i++) {
      await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.5')
        .send({ email: 'ana@example.com', password: 'wrong-password' })
    }
    const blocked = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.5')
      .send({ email: 'ana@example.com', password: 'wrong-password' })
    expect(blocked.status).toBe(429)

    // Un cliente distinto detrás del mismo proxy debe tener su propio cupo.
    const other = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.9')
      .send({ email: 'ana@example.com', password: 'wrong-password' })
    expect(other.status).not.toBe(429)
  })

  it('bloquea PATCH /api/auth/password tras 10 intentos, aparte del cupo de login', async () => {
    const request = require('supertest')
    const app = require('../index').default
    const jwt = require('jsonwebtoken')
    const pool = require('../db/pool').default as { query: jest.Mock }

    const hashed = await bcrypt.hash('current-pass', 10)
    pool.query.mockResolvedValue({
      rows: [{ id: 1, email: 'ana@example.com', password: hashed, role: 'customer' }],
      rowCount: 1,
    })

    const token = jwt.sign({ id: 1, role: 'customer' }, process.env.JWT_SECRET!, { expiresIn: '1h' })

    let lastStatus = 0
    for (let i = 0; i < 11; i++) {
      const res = await request(app)
        .patch('/api/auth/password')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Forwarded-For', '203.0.113.5')
        .send({ current_password: 'wrong', new_password: 'another-pass' })
      lastStatus = res.status
    }

    expect(lastStatus).toBe(429)
  })
})
