import { Router } from 'express'
import { body } from 'express-validator'
import { register, login, me, changePassword } from '../controllers/auth.controller.js'
import { validate } from '../middleware/validate.js'
import { asyncHandler } from '../middleware/errorHandler.js'
import { authenticate } from '../middleware/auth.js'
import { authLimiter } from '../middleware/rateLimit.js'

const router = Router()

router.post(
  '/register',
  authLimiter,
  body('name').notEmpty().trim().withMessage('El nombre es obligatorio'),
  body('email').isEmail().normalizeEmail().withMessage('Email no válido'),
  body('password').isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres'),
  validate,
  asyncHandler(register)
)

router.post(
  '/login',
  authLimiter,
  body('email').isEmail().normalizeEmail().withMessage('Email no válido'),
  body('password').notEmpty().withMessage('La contraseña es obligatoria'),
  validate,
  asyncHandler(login)
)

router.get('/me', authenticate, asyncHandler(me))

router.patch(
  '/password',
  authLimiter,
  authenticate,
  body('current_password').isString().notEmpty().withMessage('La contraseña actual es obligatoria'),
  body('new_password').isString().isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres')
    // bcrypt ignora lo que pase de 72 bytes
    .custom((v) => Buffer.byteLength(String(v)) <= 72).withMessage('La contraseña es demasiado larga'),
  validate,
  asyncHandler(changePassword)
)

export default router
