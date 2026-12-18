// Offline desktop use. Only this machine can connect to the local register.
process.env.HOST = '127.0.0.1'
await import('./server/index.mjs')
