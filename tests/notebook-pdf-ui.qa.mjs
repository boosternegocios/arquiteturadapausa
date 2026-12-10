import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
const output=await mkdtemp(join(tmpdir(),'arq-notebook-list-'))
try {
  for(const width of [375,768,1440]) {
    const page=await browser.newPage({viewport:{width,height:950}})
    const assets=Array.from({length:15},(_,index)=>({id:index+1,asset_url:null,storage_path:null,file_name:null,file_size:null}))
    assets[0]={...assets[0],storage_path:'1/00000000-0000-4000-8000-000000000001.pdf',file_name:'A Relação com o Tempo.pdf',file_size:1048576}
    assets[2].asset_url='https://example.invalid/third.pdf'
    const originalFirst=structuredClone(assets[0])
    let uploads=0,failPatch=false,failDelete=false
    const removed=[],errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/rest/v1/notebook_assets*',async route=>{
      if(route.request().method()==='PATCH') {
        if(failPatch)return route.fulfill({status:500,json:{message:'Erro de teste'}})
        const id=Number(new URL(route.request().url()).searchParams.get('id').replace('eq.',''))
        assets[id-1]={...assets[id-1],...route.request().postDataJSON()}
        return route.fulfill({json:assets[id-1]})
      }
      return route.fulfill({json:assets})
    })
    await page.route('**/storage/v1/object/notebook-files**',async route=>{
      if(route.request().method()==='DELETE'){
        if(failDelete)return route.fulfill({status:500,json:{message:'Falha de exclusão'}})
        removed.push(...route.request().postDataJSON().prefixes)
        return route.fulfill({json:[]})
      }
      uploads++
      return route.fulfill({json:{Key:'notebook-files/test.pdf',Id:'test-id'}})
    })
    await page.goto('http://127.0.0.1:5184/tests/notebook-library-preview.html')
    const rows=page.getByRole('list',{name:'Lista de cadernos'}).getByRole('listitem')
    await rows.nth(14).waitFor()
    assert.equal(await rows.count(),15)
    const first=rows.nth(0),second=rows.nth(1),third=rows.nth(2)
    await first.getByRole('button',{name:'Abrir PDF',exact:true}).waitFor()
    await first.getByRole('button',{name:'Excluir PDF',exact:true}).click()
    await first.getByRole('button',{name:'Cancelar',exact:true}).click()
    assert.equal(removed.length,0)
    await second.getByRole('button',{name:'Anexar PDF',exact:true}).click()
    const input=second.locator('input[type=file]')
    await input.setInputFiles({name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('not pdf')})
    await second.getByRole('alert').filter({hasText:'não é um PDF válido'}).waitFor()
    assert.equal(uploads,0)
    await input.setInputFiles({name:'Gestão de Energia.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')})
    await second.getByRole('button',{name:'Salvar PDF',exact:true}).click()
    await second.getByRole('status').filter({hasText:'PDF salvo neste caderno'}).waitFor()
    assert.equal(uploads,1)
    assert.match(assets[1].storage_path,/^2\//)
    assert.deepEqual(assets[0],originalFirst)
    const secondPath=assets[1].storage_path
    await page.reload()
    await second.getByRole('button',{name:'Alterar PDF',exact:true}).click()
    await second.locator('input[type=file]').setInputFiles({name:'Gestão de Energia - versão 2.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')})
    await second.getByRole('button',{name:'Salvar PDF',exact:true}).click()
    await second.getByRole('status').waitFor()
    assert.notEqual(assets[1].storage_path,secondPath)
    assert.deepEqual(assets[0],originalFirst)
    await page.screenshot({path:join(output,`notebook-list-${width}.png`),fullPage:true})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Overflow at ${width}`)
    failPatch=true
    await second.getByRole('button',{name:'Excluir PDF',exact:true}).click()
    await second.getByRole('button',{name:'Confirmar exclusão',exact:true}).click()
    await second.getByRole('alert').filter({hasText:'Não foi possível excluir o anexo'}).waitFor()
    assert.equal(removed.length,0)
    assert.ok(assets[1].storage_path)
    failPatch=false;failDelete=true
    await second.getByRole('button',{name:'Confirmar exclusão',exact:true}).click()
    await second.getByRole('alert').filter({hasText:'falta apagar o arquivo'}).waitFor()
    assert.equal(assets[1].storage_path,null)
    failDelete=false
    await second.getByRole('button',{name:'Tentar excluir arquivo',exact:true}).click()
    await second.getByRole('status').filter({hasText:'Arquivo excluído do armazenamento'}).waitFor()
    assert.equal(removed.length,1)
    assert.match(removed[0],/^2\//)
    assert.deepEqual(assets[0],originalFirst)
    await third.getByRole('button',{name:'Excluir link',exact:true}).click()
    await third.getByRole('button',{name:'Confirmar exclusão',exact:true}).click()
    await third.getByRole('status').filter({hasText:'Link removido'}).waitFor()
    assert.equal(assets[2].asset_url,null)
    assert.equal(removed.length,1)
    await page.reload()
    await second.getByRole('button',{name:'Anexar PDF',exact:true}).waitFor()
    await first.getByRole('button',{name:'Abrir PDF',exact:true}).waitFor()
    assert.deepEqual(errors,[])
    await page.close()
  }
  console.log(`Notebook list QA passed: 15 items, isolation, upload, replacement, deletion/cancellation, failure/retry, reload, 375/768/1440px. Screenshots: ${output}`)
} finally {await browser.close()}
