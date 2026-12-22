/** Tests contra PostgreSQL. La base de datos se elige con DATABASE_URL y su nombre tiene que acabar en _test. */
module.exports = {
  ...require('./jest.config.js'),
  testMatch: ['**/__integration__/**/*.test.ts'],
}
