import bcrypt from 'bcryptjs'
import pool from './pool.js'

/**
 * Crea la cuenta de administrador, o le cambia la contraseña si ya existe.
 * Los datos llegan por variables de entorno para que no queden en el repositorio.
 */
async function main(): Promise<void> {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error('Hacen falta ADMIN_EMAIL y ADMIN_PASSWORD (mínimo 12 caracteres)')
  }

  await pool.query(
    `INSERT INTO users (name, email, password, role) VALUES ('Admin', $1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET password = EXCLUDED.password, role = 'admin'`,
    [ADMIN_EMAIL, await bcrypt.hash(ADMIN_PASSWORD, 10)]
  )
  console.log(`Administrador listo: ${ADMIN_EMAIL}`)
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => pool.end())
