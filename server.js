import http from 'http'

import { app } from './app.js'
import { setupSocketAPI, closeSocketAPI } from './services/socket.service.js'
import { dbService } from './services/db.service.js'
import { logger } from './services/logger.service.js'

const SHUTDOWN_TIMEOUT_MS = 10_000

const server = http.createServer(app)
setupSocketAPI(server)

const port = process.env.PORT || 3030
server.listen(port, () => {
    logger.info('Server is running on port: ' + port)
})

// --- Graceful shutdown ----------------------------------------------------
// On SIGTERM/SIGINT (deploys, Ctrl+C, nodemon restarts): stop accepting new
// connections, let in-flight requests finish, then close sockets and Mongo.

let isShuttingDown = false

async function shutdown(reason, exitCode = 0) {
    if (isShuttingDown) return
    isShuttingDown = true
    logger.info(`Shutting down (${reason})...`)

    // If something hangs (e.g. a long-lived keep-alive connection), don't wait forever
    setTimeout(() => {
        logger.error('Shutdown timed out, forcing exit')
        process.exit(1)
    }, SHUTDOWN_TIMEOUT_MS).unref()

    try {
        // Closes all socket.io clients and the HTTP server, and waits for open requests
        await closeSocketAPI()
        await new Promise(resolve => server.close(() => resolve()))
        await dbService.close()
        logger.info('Shutdown complete')
    } catch (err) {
        logger.error('Error during shutdown', err)
        exitCode = 1
    }
    process.exit(exitCode)
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

process.on('unhandledRejection', err => {
    logger.error('Unhandled promise rejection', err)
})

// After an uncaught exception the process may be in a bad state - log and exit cleanly
process.on('uncaughtException', err => {
    logger.error('Uncaught exception', err)
    shutdown('uncaughtException', 1)
})
