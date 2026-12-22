import { motivoNoReservable } from '../utils/horario'

// Martes 22 de diciembre de 2026, 13:45 en Madrid (12:45 UTC)
const AHORA = new Date('2026-12-22T12:45:00Z')
const motivo = (date: string, time: string, ahora = AHORA) => motivoNoReservable(date, time, ahora)

describe('motivoNoReservable', () => {
  it('acepta las horas de apertura, incluida la primera', () => {
    expect(motivo('2026-12-23', '13:30')).toBeNull()
    expect(motivo('2026-12-23', '20:30')).toBeNull()
    expect(motivo('2026-12-27', '14:00')).toBeNull()
  })

  it('rechaza los lunes', () => {
    expect(motivo('2026-12-28', '14:00')).toMatch(/cerrado ese día/)
  })

  it('rechaza las cenas del domingo y las horas fuera de turno', () => {
    expect(motivo('2026-12-27', '21:00')).toMatch(/cerrado a esa hora/)
    expect(motivo('2026-12-23', '13:00')).toMatch(/cerrado a esa hora/)
    expect(motivo('2026-12-23', '16:00')).toMatch(/cerrado a esa hora/)
    expect(motivo('2026-12-23', '20:00')).toMatch(/cerrado a esa hora/)
    expect(motivo('2026-12-23', '25:99')).toMatch(/cerrado a esa hora/)
  })

  it('el viernes y el sábado se cierra media hora más tarde', () => {
    expect(motivo('2026-12-23', '23:00')).toMatch(/cerrado a esa hora/)
    expect(motivo('2026-12-26', '23:00')).toBeNull()
  })

  it('rechaza lo que ya ha pasado según la hora de Madrid', () => {
    expect(motivo('2026-12-20', '14:00')).toMatch(/ya ha pasado/)
    expect(motivo('2026-12-22', '13:30')).toMatch(/ya ha pasado/)
    expect(motivo('2026-12-22', '14:00')).toBeNull()
    // En verano Madrid va dos horas por delante de UTC: 12:05 UTC son las 14:05.
    expect(motivo('2026-07-15', '14:00', new Date('2026-07-15T12:05:00Z'))).toMatch(/ya ha pasado/)
  })
})
