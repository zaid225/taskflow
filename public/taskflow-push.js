self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('TaskFlow', {
    body: 'Open TaskFlow to check your workspace inbox.',
    tag: 'taskflow-inbox',
    icon: '/taskflow.svg',
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/organizations?inbox=1'))
})
