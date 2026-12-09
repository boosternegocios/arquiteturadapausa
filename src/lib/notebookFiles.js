export const NOTEBOOK_BUCKET = 'notebook-files'
export const NOTEBOOK_FILE_LIMIT = 20 * 1024 * 1024
export const NOTEBOOK_ASSET_FIELDS = 'id,asset_url,storage_path,file_name,file_size'

export async function validateNotebookPdf(file) {
  if (!file || !/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) throw new Error('Selecione um arquivo PDF.')
  if (!file.size || file.size > NOTEBOOK_FILE_LIMIT) throw new Error('O PDF deve ter até 20 MB e não pode estar vazio.')
  if (new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') throw new Error('O arquivo selecionado não é um PDF válido.')
}

export async function saveNotebookPdf(client, id, file) {
  await validateNotebookPdf(file)
  const path = `${id}/${crypto.randomUUID()}.pdf`
  const bucket = client.storage.from(NOTEBOOK_BUCKET)
  const { error: uploadError } = await bucket.upload(path, file, { contentType: 'application/pdf', upsert: false })
  if (uploadError) throw new Error('Não foi possível enviar o PDF. Tente novamente.', { cause: uploadError })
  try {
    const { data, error } = await client.from('notebook_assets').update({
      asset_url: null, storage_path: path, file_name: file.name, file_size: file.size,
    }).eq('id', id).select(NOTEBOOK_ASSET_FIELDS).single()
    if (error || !data) throw error || new Error('Caderno não encontrado.')
    return data
  } catch (error) {
    await bucket.remove([path]).catch(() => {})
    throw new Error('Não foi possível vincular o PDF ao caderno. O material anterior foi mantido.', { cause: error })
  }
}

export async function notebookDownloadUrl(client, asset) {
  if (!asset.storage_path) return asset.asset_url
  const { data, error } = await client.storage.from(NOTEBOOK_BUCKET).createSignedUrl(asset.storage_path, 3600)
  if (error || !data?.signedUrl) throw new Error('Não foi possível abrir o PDF agora.')
  return data.signedUrl
}
