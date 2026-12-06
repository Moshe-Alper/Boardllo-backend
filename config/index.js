import configProd from './prod.js';
import configDev from './dev.js';
import configTest from './test.js';

export var config;

if (process.env.NODE_ENV === 'production') {
  config = configProd;
} else if (process.env.NODE_ENV === 'test') {
  config = configTest;
} else {
  config = configDev;
}

// config.isGuestMode = true

// Browser origins allowed to call the API and open sockets (cookies included).
// ALLOWED_ORIGINS is a comma-separated list, e.g.
//   ALLOWED_ORIGINS=https://app.example.com,https://staging.example.com
// Without it, production allows no cross-origin callers (the frontend is served
// from this same server), and development allows the local Vite / CRA ports.
const DEV_ORIGINS = [
  'http://127.0.0.1:3000',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:5154',
  'http://localhost:5154',
]

export const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean)
  : process.env.NODE_ENV === 'production' ? [] : DEV_ORIGINS
