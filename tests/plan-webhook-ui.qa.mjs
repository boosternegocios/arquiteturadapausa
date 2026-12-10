import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
try{
  for(const width of [375,768,1440]){
    const page=await browser.newPage({viewport:{width,height:950}})
    let fail=true
    const calls=[],errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/functions/v1/test-plan-webhook',async route=>{
      const body=route.request().postDataJSON();calls.push(body)
      return route.fulfill({status:fail?400:200,json:fail?{error:'Cadastre e salve a URL de produção deste gatilho em Admin → Webhooks antes de testar.'}:{success:true,message:`O n8n confirmou o envio de teste para ${body.email}.`}})
    })
    await page.goto('http://127.0.0.1:5184/tests/plan-webhook-preview.html')
    assert.equal(await page.getByRole('button',{name:'Testar',exact:true}).count(),5)
    await page.getByRole('article').filter({hasText:'Ciclo Trimestral'}).getByRole('button',{name:'Testar'}).click()
    const dialog=page.getByRole('dialog')
    await dialog.getByLabel('E-mail que receberá o teste').fill('teste@example.com')
    assert.equal(await dialog.getByLabel('Tipo de e-mail').inputValue(),'notebook_due')
    await dialog.getByLabel('Envio da trilha').selectOption('2')
    await dialog.getByLabel('Maior cansaço simulado').selectOption('emocional')
    await dialog.getByRole('button',{name:'Enviar teste para este e-mail'}).click()
    await dialog.getByRole('alert').filter({hasText:'URL de produção'}).waitFor()
    assert.equal(calls[0].email,'teste@example.com');assert.equal(calls[0].sequence,2);assert.equal(calls[0].fatigue,'emocional')
    fail=false
    await dialog.getByRole('button',{name:'Enviar teste para este e-mail'}).click()
    await dialog.getByRole('status').filter({hasText:'confirmou o envio'}).waitFor()
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    await dialog.getByRole('button',{name:'Fechar teste'}).click()
    await page.getByRole('article').filter({hasText:'Diamante'}).getByRole('button',{name:'Testar'}).click()
    assert.equal(await dialog.getByLabel('Tipo de e-mail').inputValue(),'mentorship_application')
    assert.equal(await dialog.getByLabel('Envio da trilha').count(),0)
    await dialog.getByRole('button',{name:'Fechar teste'}).click()
    assert.deepEqual(errors,[])
    await page.close()
  }
  console.log('Plan email test UI passed: all five plans, custom recipient, notebook selection, errors/success, responsive dialog.')
}finally{await browser.close()}
