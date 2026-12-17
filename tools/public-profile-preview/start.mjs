import { createPreview } from './server.mjs'
const port = 4174
const server = await createPreview({ port })
server.listen(port, '127.0.0.1', () => console.log('Dummy-data preview: http://127.0.0.1:' + port))
