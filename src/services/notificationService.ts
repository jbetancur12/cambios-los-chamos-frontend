// services/notificationService.ts — Servicio central de notificaciones PWA (FCM)
import { initializeApp } from 'firebase/app'
import { getMessaging, getToken, onMessage, type Messaging } from 'firebase/messaging'
import { firebaseConfig } from '@/firebase/firebase-config'
import { api } from '@/lib/api'

const VAPID_KEY = 'BI_FEgdPPC_vjcRTYCK7tSJVM9wF7m9KN8pBR2FlNgpYnN1SbM7r2j6UEe5q6W1Ornf5ZkrlKtztmCu9A8j0iuQ'

export interface NotificationPayload {
  title?: string
  body?: string
  data?: Record<string, string>
}

let messaging: Messaging | null = null

export function isNotificationSupported(): boolean {
  return (
    typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext
  )
}

export function getPermissionState(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported'
  return Notification.permission
}

async function getMessagingInstance(): Promise<Messaging> {
  if (!messaging) {
    const app = initializeApp(firebaseConfig)
    messaging = getMessaging(app)
  }
  return messaging
}

async function registerFcmServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register('/custom-sw/firebase-messaging-sw.js')

  // La primera vez hay que esperar a que se active: antes de eso el navegador no permite suscribirse a push
  const worker = registration.installing ?? registration.waiting
  if (!registration.active && worker) {
    await new Promise<void>((resolve) => {
      const check = () => {
        if (worker.state === 'activated' || worker.state === 'redundant') resolve()
      }
      worker.addEventListener('statechange', check)
      check()
    })
  }
  return registration
}

// Pedidos de token en curso y último token guardado, para no repetir el trabajo en la misma sesión
let pendingToken: Promise<string> | null = null
let lastSaved: string | null = null

/**
 * Único punto que pide el token FCM, siempre con el service worker de Firebase. Pedirlo con otro service worker
 * (por ejemplo el de la PWA) hace que Firebase anule el token anterior y cree uno nuevo en cada apertura de la app.
 */
async function fetchToken(): Promise<string> {
  pendingToken ??= (async () => {
    const instance = await getMessagingInstance()
    return getToken(instance, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: await registerFcmServiceWorker(),
    })
  })().finally(() => {
    pendingToken = null
  })
  return pendingToken
}

async function syncToken(userId: string): Promise<boolean> {
  const token = await fetchToken()
  if (!token) return false

  const key = `${userId}:${token}`
  if (lastSaved === key) return true
  lastSaved = key
  if (!(await saveTokenToBackend(userId, token))) lastSaved = null
  return true
}

async function saveTokenToBackend(userId: string, token: string): Promise<boolean> {
  try {
    await api.post('/notifications/save-token', { userId, token })
    return true
  } catch (error) {
    console.error('[FCM] Error en saveTokenToBackend:', error)
    return false
  }
}

/**
 * Pide permiso de notificación (opt-in) y guarda el token FCM del usuario.
 * Devuelve 'granted' | 'denied'.
 */
export async function requestPermission(userId: string): Promise<'granted' | 'denied'> {
  if (!isNotificationSupported()) {
    console.warn('[FCM] Notificaciones no soportadas en este contexto')
    return 'denied'
  }

  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      console.warn('[FCM] Permiso de notificaciones denegado')
      return 'denied'
    }

    if (!(await syncToken(userId))) {
      console.warn('[FCM] No se pudo obtener el token.')
      return 'denied'
    }

    return 'granted'
  } catch (error) {
    console.error('[FCM] Error obteniendo token:', error)
    return 'denied'
  }
}

/**
 * Re-obtiene y re-guarda el token por sesión.
 * FCM v12 modular no expone onTokenRefresh; refrescar en cada sesión
 * cubre la rotación de token entre sesiones.
 */
export async function refreshToken(userId: string): Promise<void> {
  if (getPermissionState() !== 'granted') return

  try {
    await syncToken(userId)
  } catch (error) {
    console.error('[FCM] Error refrescando token:', error)
  }
}

/**
 * Escucha mensajes en primer plano (app abierta). Devuelve unsubscribe.
 */
export async function listenForegroundMessages(handler: (payload: NotificationPayload) => void): Promise<() => void> {
  if (!isNotificationSupported()) return () => {}

  try {
    const instance = await getMessagingInstance()
    await registerFcmServiceWorker().catch(() => {})
    return onMessage(instance, handler)
  } catch (error) {
    console.error('[FCM] Error configurando listener de foreground:', error)
    return () => {}
  }
}

// --- Pub/sub de cambios de permiso (para re-renderizar UI) ---
const permissionChangeListeners = new Set<() => void>()

export function subscribePermissionChanges(listener: () => void): () => void {
  permissionChangeListeners.add(listener)
  return () => {
    permissionChangeListeners.delete(listener)
  }
}

export function emitPermissionChanged(): void {
  permissionChangeListeners.forEach((listener) => listener())
}
