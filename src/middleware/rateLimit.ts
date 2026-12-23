import rateLimit from 'express-rate-limit'

// FORCE_RATE_LIMIT permite activar el límite real en los tests que lo necesitan,
// sin afectar al resto de la suite (que corre con NODE_ENV=test y lo quiere desactivado).
const skip = () => process.env.NODE_ENV === 'test' && process.env.FORCE_RATE_LIMIT !== '1'

// Solo para los endpoints de autenticación sensibles a fuerza bruta (login, registro,
// cambio de contraseña). GET /api/auth/me NO usa este limiter: la web lo llama en cada
// carga con sesión activa y no debería competir por el mismo cupo que los intentos de login.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skip,
  message: { error: 'Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.' },
  standardHeaders: true,
  legacyHeaders: false,
})

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  skip,
  message: { error: 'Demasiadas peticiones. Vuelve a intentarlo en un minuto.' },
  standardHeaders: true,
  legacyHeaders: false,
})
