/**
 * Cuenta de administrador de la demo. Su contraseña es pública para que cualquiera
 * pruebe el panel, así que nadie debe poder cambiarla y dejar fuera a los demás.
 */
export function esCuentaDemo(email: string): boolean {
  return email.toLowerCase() === (process.env.DEMO_EMAIL ?? 'admin@restaurant.com').toLowerCase()
}
