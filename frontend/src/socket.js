import { io } from 'socket.io-client'
import { getCachedListResource, getCachedResource } from 'frappe-ui'

let socketInstance = null

// for stores that live outside the component tree (no $socket injection)
export function getSocket() {
  return socketInstance
}

export function initSocket() {
  let socketio_port = window.socketio_port || 9000
  let host = window.location.hostname
  let siteName = window.site_name
  let port = window.location.port ? `:${socketio_port}` : ''
  let protocol = port ? 'http' : 'https'
  let url = `${protocol}://${host}${port}/${siteName}`

  let socket = io(url, {
    withCredentials: true,
    // Retry for good, with growing random gaps, so open tabs don't all
    // reconnect at the same moment while the server is slow.
    reconnectionDelay: 2000,
    reconnectionDelayMax: 30000,
    randomizationFactor: 0.5,
  })
  socket.on('refetch_resource', (data) => {
    if (data.cache_key) {
      let resource =
        getCachedResource(data.cache_key) ||
        getCachedListResource(data.cache_key)
      if (resource) {
        resource.reload()
      }
    }
  })
  socketInstance = socket
  return socket
}
