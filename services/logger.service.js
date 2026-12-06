import fs from 'fs'
import { asyncLocalStorage } from './als.service.js'

export const logger = {
	debug: (...args) => doLog('DEBUG', ...args),
	info: (...args) => doLog('INFO', ...args),
	warn: (...args) => doLog('WARN', ...args),
	error: (...args) => doLog('ERROR', ...args),
}

const logsDir = './logs'

fs.mkdirSync(logsDir, { recursive: true }) // no-op if it exists; parallel test workers may race here

function doLog(level, ...args) {
	// Keep test output readable and don't write test runs into the log file
	if (process.env.NODE_ENV === 'test' && !process.env.TEST_LOGS) return

	const store = asyncLocalStorage.getStore()
	const userId = store?.loggedinUser?._id

	const strs = args.map(arg => (typeof arg === 'string' || _isError(arg) ? arg : JSON.stringify(arg)))

    if(userId) strs.push(userId)

	const line = `${_getTime()} - ${level} - ${strs.join(' | ')}\n`
	console.log(line)

	fs.appendFile(`${logsDir}/backend.log`, line, err => {
		if (err) console.log('FATAL: cannot write to log file')
	})
}

function _getTime() {
	let now = new Date()
	return now.toLocaleString('he')
}

function _isError(e) {
	return e && e.stack && e.message
}
