import jwt from 'jsonwebtoken'
import request from 'supertest'
import app from '../index'
import pool from '../db/pool'
import { makeToken } from './helpers'

jest.mock('../db/pool', () => ({ __esModule: true, default: { query: jest.fn() } }))

const mockQuery = (pool as any).query as jest.Mock

const adminToken = makeToken(1, 'admin')
const customerToken = makeToken(2, 'customer')

const fakeTables = [
  { id: 1, number: 1, capacity: 2, location: 'interior', is_active: true },
  { id: 2, number: 2, capacity: 4, location: 'terraza', is_active: true },
]

describe('GET /api/tables', () => {
  it('devuelve la lista de mesas', async () => {
    mockQuery.mockResolvedValueOnce({ rows: fakeTables, rowCount: 2 })

    const res = await request(app).get('/api/tables')

    expect(res.status).toBe(200)
    expect(res.body.tables).toHaveLength(2)
    expect(res.body.total).toBe(2)
  })

  it('acepta filtros válidos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [fakeTables[1]], rowCount: 1 })

    const res = await request(app)
      .get('/api/tables')
      .query({ location: 'terraza', guests: 4, date: '2026-07-15', time: '21:00' })

    expect(res.status).toBe(200)
  })

  it('devuelve 422 con filtros inválidos', async () => {
    const res = await request(app)
      .get('/api/tables')
      .query({ location: 'azotea', guests: -1 })

    expect(res.status).toBe(422)
  })
})

describe('GET /api/tables?includeInactive=true', () => {
  const inactiva = { id: 3, number: 3, capacity: 6, location: 'interior', is_active: false }

  // El pool simulado hace caso al filtro de la consulta: así se comprueba qué
  // mesas salen, y no solo que la ruta responda.
  beforeEach(() => {
    mockQuery.mockImplementation(async (sql: string) => {
      const rows = [...fakeTables, inactiva].filter((t) => t.is_active || !sql.includes('is_active = true'))
      return { rows, rowCount: rows.length }
    })
  })

  const pedir = (query: Record<string, string>, token?: string) => {
    const req = request(app).get('/api/tables').query(query)
    return token ? req.set('Authorization', `Bearer ${token}`) : req
  }
  const ids = (res: request.Response) => res.body.tables.map((t: { id: number }) => t.id)

  it('el administrador recibe también las inactivas', async () => {
    const res = await pedir({ includeInactive: 'true' }, adminToken)

    expect(res.status).toBe(200)
    expect(ids(res)).toEqual([1, 2, 3])
    expect(res.body.total).toBe(3)
  })

  it.each([
    ['un cliente', customerToken],
    ['un visitante sin sesión', undefined],
    ['un token inválido', 'no-es-un-token'],
    ['un administrador con el token caducado', jwt.sign({ id: 1, role: 'admin' }, process.env.JWT_SECRET!, { expiresIn: -1 })],
    ['un token de administrador firmado con otra clave', jwt.sign({ id: 1, role: 'admin' }, 'otra-clave')],
  ])('%s recibe solo las activas', async (_quien, token) => {
    const res = await pedir({ includeInactive: 'true' }, token)

    expect(res.status).toBe(200)
    expect(ids(res)).toEqual([1, 2])
    expect(res.body.total).toBe(2)
  })

  it.each([{}, { includeInactive: 'false' }])('el administrador recibe solo las activas si no las pide (%j)', async (query) => {
    const res = await pedir(query as Record<string, string>, adminToken)

    expect(ids(res)).toEqual([1, 2])
  })

  it('al consultar disponibilidad no salen inactivas ni para el administrador', async () => {
    const res = await pedir({ includeInactive: 'true', date: '2026-07-15', time: '21:00' }, adminToken)

    expect(res.status).toBe(200)
    expect(ids(res)).toEqual([1, 2])
  })
})

describe('POST /api/tables', () => {
  it('crea una mesa si es admin', async () => {
    const newTable = { id: 3, number: 3, capacity: 6, location: 'interior', is_active: true }
    mockQuery.mockResolvedValueOnce({ rows: [newTable] })

    const res = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ number: 3, capacity: 6, location: 'interior' })

    expect(res.status).toBe(201)
    expect(res.body.table.number).toBe(3)
  })

  it('devuelve 403 si no es admin', async () => {
    const res = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ number: 3, capacity: 6 })

    expect(res.status).toBe(403)
  })

  it('devuelve 401 sin token', async () => {
    const res = await request(app).post('/api/tables').send({ number: 3, capacity: 6 })
    expect(res.status).toBe(401)
  })

  it('devuelve 422 con datos inválidos', async () => {
    const res = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ number: -1, capacity: 999, location: 'azotea' })

    expect(res.status).toBe(422)
  })
})

describe('PATCH /api/tables/:id', () => {
  it('actualiza una mesa si es admin', async () => {
    const updated = { ...fakeTables[0], capacity: 4 }
    mockQuery.mockResolvedValueOnce({ rows: [updated], rowCount: 1 })

    const res = await request(app)
      .patch('/api/tables/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ capacity: 4 })

    expect(res.status).toBe(200)
    expect(res.body.table.capacity).toBe(4)
  })

  it('devuelve 404 si la mesa no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

    const res = await request(app)
      .patch('/api/tables/999')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ capacity: 4 })

    expect(res.status).toBe(404)
  })

  it('devuelve 422 con ID inválido', async () => {
    const res = await request(app)
      .patch('/api/tables/abc')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ capacity: 4 })

    expect(res.status).toBe(422)
  })
})
