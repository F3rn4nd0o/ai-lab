import { app } from './app'
import { env } from './env'

app
  .listen({ port: env.PORT, host: env.HOST })
  .then(() => {
    console.log(`AI API running at http://${env.HOST}:${env.PORT}`)
  })
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
 