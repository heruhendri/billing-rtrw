/**
 * PM2 Production Configuration for Billing RTRW & RADIUS System.
 * IMPORTANT: Always run in fork mode with instances: 1 because SQLite,
 * node-cron, Baileys WhatsApp bot, UDP RADIUS, and Built-in ACS share state
 * inside a single Node.js process.
 */
module.exports = {
  apps: [
    {
      name: 'billing',
      script: 'app-customer.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      kill_timeout: 12000,
      listen_timeout: 10000,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
