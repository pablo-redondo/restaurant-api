-- La restricción contaba también las reservas canceladas, así que una mesa
-- cancelada no se podía volver a reservar a esa hora.
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS no_overlap;

CREATE UNIQUE INDEX IF NOT EXISTS reservas_activas_por_mesa
  ON reservations (table_id, date, time)
  WHERE status <> 'cancelled';
