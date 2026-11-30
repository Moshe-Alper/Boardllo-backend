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
