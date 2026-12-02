'use client'
import { useEffect, useState } from 'react'

// Notificação de venda para o painel, com o aplicativo fechado.
//
// Web Push padrão, com VAPID, falando com o service worker do próprio escopo
// `/lupaadmin` e com a tabela `lupa_push_subscriptions`. Sem serviço de terceiro
// no meio: a inscrição é do navegador, o envio é do nosso servidor, e só recebe
// quem tem papel de admin.
//
// A chave pública VAPID é pública por definição; a privada fica no servidor.

function urlBase64ToUint8Array(base64: string) {
  const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=')
  const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

export default function PushNotifications() {
  const [supported, setSupported] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const publicKey = process.env.NEXT_PUBLIC_LUPA_VAPID_PUBLIC_KEY ?? ''

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !publicKey) return
    // O estado sai do navegador, não de um palpite: a permissão pode ter sido
    // revogada fora da nossa tela. Por isso os dois sinais são definidos depois
    // que o service worker responde, e não no corpo do efeito.
    void navigator.serviceWorker.ready
      .then(registration => registration.pushManager.getSubscription())
      .then(subscription => {
        setSupported(true)
        setSubscribed(Boolean(subscription))
      })
      .catch(() => setSupported(true))
  }, [publicKey])

  async function enable() {
    setBusy(true)
    setMessage('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Permita as notificações da Lupa neste aparelho.')
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
      const payload = subscription.toJSON()
      const response = await fetch('/api/lupa/admin/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Lupa-Request': '1' },
        body: JSON.stringify({ endpoint: payload.endpoint, keys: payload.keys, userAgent: navigator.userAgent }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Não foi possível salvar a inscrição.')
      setSubscribed(true)
      setMessage('Alertas ativados neste aparelho.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível ativar os alertas.')
    } finally {
      setBusy(false)
    }
  }

  async function disable() {
    setBusy(true)
    setMessage('')
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()
      if (subscription) {
        await fetch(`/api/lupa/admin/push?endpoint=${encodeURIComponent(subscription.endpoint)}`, {
          method: 'DELETE',
          headers: { 'X-Lupa-Request': '1' },
        })
        await subscription.unsubscribe()
      }
      setSubscribed(false)
      setMessage('Alertas desativados neste aparelho.')
    } catch {
      setMessage('Não foi possível desativar os alertas.')
    } finally {
      setBusy(false)
    }
  }

  async function sendTest() {
    setBusy(true)
    try {
      const response = await fetch('/api/lupa/admin/push/test', { method: 'POST', headers: { 'X-Lupa-Request': '1' } })
      const body = await response.json()
      setMessage(response.ok ? `Teste enviado para ${body.sent} aparelho(s).` : (body.error || 'Falha no envio.'))
    } catch {
      setMessage('Falha no envio.')
    } finally {
      setBusy(false)
    }
  }

  if (!supported) return null

  return (
    <div style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 120, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {message && <small style={{ background: '#fff', padding: '8px 12px', borderRadius: 10, boxShadow: '0 6px 18px #10281b1a' }}>{message}</small>}
      {subscribed && (
        <button type="button" disabled={busy} onClick={() => void sendTest()} style={{ border: '1px solid #12885d', borderRadius: 999, padding: '10px 14px', background: '#fff', color: '#12885d', fontWeight: 700 }}>
          Enviar teste
        </button>
      )}
      <button type="button" disabled={busy} onClick={() => void (subscribed ? disable() : enable())} style={{ border: 0, borderRadius: 999, padding: '11px 16px', background: '#12885d', color: '#fff', fontWeight: 700 }}>
        {subscribed ? 'Alertas ativos' : 'Ativar alertas'}
      </button>
    </div>
  )
}
