'use client'

import { useEffect } from 'react'

export default function PwaRegister({ version }: { version: string }) {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    let disposed = false
    let reloading = false
    let hadController = Boolean(navigator.serviceWorker.controller)

    const reloadForUpdate = () => {
      if (reloading || disposed) return
      reloading = true
      location.reload()
    }
    const checkVersion = async () => {
      if (document.visibilityState !== 'visible' || version === 'development') return
      try {
        const response = await fetch('/api/app-version', { cache: 'no-store' })
        const body = await response.json() as { version?: string }
        if (body.version && body.version !== version) reloadForUpdate()
      } catch { /* Retry when the app comes online or becomes visible. */ }
    }
    const update = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/lupaadmin/sw.js', { scope: '/lupaadmin', updateViaCache: 'none' })
        await registration.update()
        registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
      } catch { /* Navigation still works without an installed worker. */ }
      void checkVersion()
    }
    const onControllerChange = () => {
      if (hadController) reloadForUpdate()
      hadController = true
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void update() }

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    window.addEventListener('online', update)
    document.addEventListener('visibilitychange', onVisible)
    void update()
    const timer = window.setInterval(checkVersion, 60_000)
    return () => {
      disposed = true
      window.clearInterval(timer)
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      window.removeEventListener('online', update)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [version])

  return null
}
