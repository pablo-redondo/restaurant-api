/**
 * Contra un PostgreSQL de verdad: lo que se prueba aquí lo decide la base de
 * datos, y con el pool simulado pasaría aunque estuviera roto.
 */
import { readFileSync } from 'fs'
import path from 'path'
import request from 'supertest'
import app from '../index'
import pool from '../db/pool'
import { migrar } from '../db/migrate'
import { makeToken } from '../__tests__/helpers'

const DB = path.join(__dirname, '..', 'db')
const FECHA = '2099-07-15' // miércoles, abierto
let cliente: string
let otro: string
let admin: string

const reservar = (token: string, time = '21:00') =>
  request(app)
    .post('/api/reservations')
    .set('Authorization', `Bearer ${token}`)
    .send({ table_id: 1, date: FECHA, time, guests: 2 })

const cambiar = (token: string, id: number, status: string) =>
  request(app)
    .patch(`/api/reservations/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ status })

beforeAll(async () => {
  const { rows } = await pool.query('SELECT current_database() AS nombre')
  if (!rows[0].nombre.endsWith('_test')) throw new Error('Estos tests borran la base de datos: su nombre tiene que acabar en _test')

  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await pool.query(readFileSync(path.join(DB, 'schema.sql'), 'utf8'))
  await migrar(pool)

  const usuarios = await pool.query(
    `INSERT INTO users (name, email, password, role) VALUES
      ('Ana', 'ana@test.dev', 'x', 'customer'),
      ('Luis', 'luis@test.dev', 'x', 'customer'),
      ('Sala', 'sala@test.dev', 'x', 'admin')
     RETURNING id`
  )
  const [a, l, s] = usuarios.rows.map((u) => u.id)
  cliente = makeToken(a, 'customer')
  otro = makeToken(l, 'customer')
  admin = makeToken(s, 'admin')
})

beforeEach(() => pool.query('TRUNCATE reservations CASCADE'))
afterAll(() => pool.end())

it('de varias peticiones a la vez por la misma mesa, solo entra una', async () => {
  const respuestas = await Promise.all(Array.from({ length: 8 }, (_, i) => reservar(i % 2 ? cliente : otro)))
  const estados = respuestas.map((r) => r.status).sort()

  expect(estados).toEqual([201, ...Array(7).fill(409)])
  for (const r of respuestas.filter((r) => r.status === 409)) {
    expect(r.body.error).toBe('La mesa ya está reservada en ese horario')
  }
})

it('una mesa cancelada se puede volver a reservar a la misma hora', async () => {
  const primera = await reservar(cliente)
  await cambiar(cliente, primera.body.reservation.id, 'cancelled').expect(200)

  await reservar(otro).expect(201)
})

it('una reserva cancelada no se puede recuperar si la mesa ya es de otro', async () => {
  const primera = await reservar(cliente)
  await cambiar(cliente, primera.body.reservation.id, 'cancelled')
  await reservar(otro)

  const res = await cambiar(admin, primera.body.reservation.id, 'confirmed')
  expect(res.status).toBe(409)
  expect(res.body.error).toBe('La mesa ya está reservada en ese horario')
})

it('un cliente no puede confirmar su propia reserva', async () => {
  const { body } = await reservar(cliente)

  await cambiar(cliente, body.reservation.id, 'confirmed').expect(403)
  await cambiar(admin, body.reservation.id, 'confirmed').expect(200)
})

it('una mesa desactivada solo la ve el administrador, que puede reactivarla', async () => {
  const activar = (is_active: boolean) =>
    request(app).patch('/api/tables/1').set('Authorization', `Bearer ${admin}`).send({ is_active }).expect(200)
  const verMesa = async (query: object, token?: string) => {
    const req = request(app).get('/api/tables').query(query)
    const res = await (token ? req.set('Authorization', `Bearer ${token}`) : req).expect(200)
    return res.body.tables.find((t: { id: number }) => t.id === 1)
  }
  const todas = { includeInactive: 'true' }

  await activar(false)
  try {
    expect(await verMesa(todas, admin)).toMatchObject({ is_active: false })
    expect(await verMesa({ ...todas, location: 'interior', guests: 1 }, admin)).toMatchObject({ is_active: false })
    expect(await verMesa(todas, cliente)).toBeUndefined()
    expect(await verMesa(todas)).toBeUndefined()
    expect(await verMesa({ ...todas, date: FECHA, time: '21:00' }, admin)).toBeUndefined()
    await reservar(admin).expect(404)
  } finally {
    await activar(true)
  }

  expect(await verMesa({})).toMatchObject({ is_active: true })
})

it('las migraciones se pueden repetir y arreglan una base de datos antigua', async () => {
  await pool.query('DROP TABLE migrations; DROP INDEX reservas_activas_por_mesa')
  await pool.query('ALTER TABLE reservations ADD CONSTRAINT no_overlap UNIQUE (table_id, date, time)')

  expect(await migrar(pool)).toEqual(['001_reservas_canceladas.sql'])
  expect(await migrar(pool)).toEqual([])

  const primera = await reservar(cliente)
  await cambiar(cliente, primera.body.reservation.id, 'cancelled')
  await reservar(otro).expect(201)
})
