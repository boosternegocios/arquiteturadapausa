type NotebookAsset = { asset_url?: string | null; storage_path?: string | null; file_name?: string | null }

export async function notebookDeliveryAsset(asset: NotebookAsset) {
  if (!asset.storage_path) return { asset_url: asset.asset_url || null, file_name: null }
  if (!/^\d{1,2}\/[0-9a-f-]{36}\.pdf$/.test(asset.storage_path)) throw new Error('Arquivo do caderno inválido.')
  const base = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!base || !key) throw new Error('Armazenamento indisponível.')
  const response = await fetch(`${base}/storage/v1/object/sign/notebook-files/${asset.storage_path}`, {
    method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 604800 }), signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('Não foi possível gerar o link do PDF para envio.')
  const data = await response.json()
  const signed = data.signedURL || data.signedUrl
  if (typeof signed !== 'string' || !signed) throw new Error('O link do PDF não foi gerado.')
  return {
    asset_url: signed.startsWith('https://') ? signed : `${base}/storage/v1/${signed.replace(/^\//, '')}`,
    file_name: asset.file_name || 'caderno.pdf',
    mime_type: 'application/pdf',
    asset_url_expires_at: new Date(Date.now() + 604800000).toISOString(),
  }
}
