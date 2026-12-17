import React from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'

// Isolated preview: all Supabase requests use fictitious data; nothing is sent.
const initial = ['user_registered', 'assessment_draft_stale'].map((event_type, index) => ({
  id: `fixture-${index}`, event_type, is_active: false,
  webhook_url: `https://example.com/webhook/${event_type}`, delay_seconds: 60, sort_order: index,
}))
let rows = JSON.parse(localStorage.getItem('webhook-switch-fixture') || 'null') || initial
let failNext = false
const requests = []
const originalFetch = window.fetch.bind(window)
window.fetch = async (input, options = {}) => {
  const url = String(input?.url || input)
  if (!url.includes('/rest/v1/')) return originalFetch(input, options)
  if (url.includes('/automation_webhook_deliveries')) return Response.json([])
  if (!url.includes('/automation_webhook_configs')) throw new Error('Unexpected preview request')
  if (options.method === 'PATCH') {
    const payload = JSON.parse(options.body)
    requests.push(payload)
    document.getElementById('requests').textContent = JSON.stringify(requests)
    await new Promise(resolve => setTimeout(resolve, 500))
    if (failNext) {
      failNext = false
      return Response.json({ message: 'Falha simulada no salvamento', code: 'fixture' }, { status: 500 })
    }
    const event = new URL(url).searchParams.get('event_type').replace('eq.', '')
    rows = rows.map(row => row.event_type === event ? { ...row, ...payload } : row)
    localStorage.setItem('webhook-switch-fixture', JSON.stringify(rows))
    return Response.json(rows.find(row => row.event_type === event))
  }
  return Response.json(rows)
}
const { AdminWebhookManager } = await import('../src/components/AdminWebhookManager')
createRoot(document.getElementById('root')).render(<><button onClick={() => { failNext = true }}>Simular falha no próximo status</button><output id="requests" aria-label="Alterações enviadas" /><AdminWebhookManager /></>)
