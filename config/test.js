// Used when NODE_ENV=test. TEST_DB_URL is set by test/setup.js to an
// in-memory MongoDB, so tests never touch the dev or production database.
export default {
  get dbURL() {
    return process.env.TEST_DB_URL
  },
  dbName: 'board_db_test',
}
