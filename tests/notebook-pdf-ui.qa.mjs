import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
try {
  for(const width of [375,768,1440]) {
    const page=await browser.newPage({viewport:{width,height:950}})
    let asset={id:1,asset_url:null,storage_path:null,file_name:null,file_size:null}
    let uploads=0
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/rest/v1/notebook_assets*',async route=>{
      if(route.request().method()==='PATCH') {
        asset={...asset,...route.request().postDataJSON()}
        return route.fulfill({json:asset})
      }
      return route.fulfill({json:[asset]})
    })
    await page.route('**/storage/v1/object/notebook-files/**',async route=>{
      uploads++
      return route.fulfill({json:{Key:'notebook-files/test.pdf',Id:'test-id'}})
    })
    await page.goto('http://127.0.0.1:5184/tests/notebook-library-preview.html')
    const input=page.locator('input[type=file]')
    await input.setInputFiles({name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('not pdf')})
    await page.getByRole('alert').filter({hasText:'não é um PDF válido'}).waitFor()
    assert.equal(uploads,0)
    await input.setInputFiles({name:'Caderno - A Relação com o Tempo.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')})
    await page.getByRole('button',{name:'Salvar PDF',exact:true}).click()
    await page.getByRole('status').filter({hasText:'PDF anexado e salvo'}).waitFor()
    assert.equal(uploads,1)
    assert.match(asset.storage_path,/^1\//)
    assert.equal(asset.asset_url,null)
    await page.reload()
    await page.getByRole('button',{name:'Abrir PDF',exact:true}).waitFor()
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Overflow at ${width}`)
    assert.deepEqual(errors,[])
    await page.getByText('Prefiro usar um link externo',{exact:true}).click()
    await page.getByLabel('Link do HTML ou PDF',{exact:true}).fill('https://example.invalid/caderno.pdf')
    await page.getByRole('button',{name:'Salvar link',exact:true}).click()
    await page.getByRole('status').filter({hasText:'Link salvo'}).waitFor()
    assert.equal(asset.storage_path,null)
    assert.equal(asset.file_name,null)
    assert.equal(asset.asset_url,'https://example.invalid/caderno.pdf')
    await page.close()
  }
  console.log('PDF library QA passed: upload, validation, reload, external-link replacement; 375/768/1440px.')
} finally {await browser.close()}
