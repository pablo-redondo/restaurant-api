/**
 * Horario de apertura. Debe coincidir con `src/lib/horario.ts` de restaurant-web,
 * que es quien decide qué horas se ofrecen; aquí se impide saltárselo.
 */
type Turno = [apertura: string, cierre: string]

/** Índice = día de la semana: 0 domingo … 6 sábado */
const TURNOS: Turno[][] = [
  [['13:30', '16:30']],
  [],
  [['13:30', '16:00'], ['20:30', '23:00']],
  [['13:30', '16:00'], ['20:30', '23:00']],
  [['13:30', '16:00'], ['20:30', '23:00']],
  [['13:30', '16:30'], ['20:30', '23:30']],
  [['13:30', '16:30'], ['20:30', '23:30']],
]

/** «YYYY-MM-DD HH:MM» en Madrid: el servidor de Fly.io corre en UTC. */
function ahoraEnMadrid(ahora: Date): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short',
  }).format(ahora)
}

/** Por qué no se puede reservar en esa fecha (YYYY-MM-DD) y hora (HH:MM), o null si se puede. */
export function motivoNoReservable(date: string, time: string, ahora = new Date()): string | null {
  const dia = date.slice(0, 10)
  const turnos = TURNOS[new Date(`${dia}T12:00:00Z`).getUTCDay()] ?? []

  if (turnos.length === 0) return 'El restaurante está cerrado ese día'
  if (!turnos.some(([abre, cierra]) => time >= abre && time < cierra)) {
    return 'El restaurante está cerrado a esa hora'
  }
  if (`${dia} ${time}` <= ahoraEnMadrid(ahora)) return 'Esa hora ya ha pasado'
  return null
}
