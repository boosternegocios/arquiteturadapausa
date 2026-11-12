import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const output = await mkdtemp(join(tmpdir(), 'arq-planos-'))
try {
  for (const width of [375,768,1440]) {
    const page = await browser.newPage({ viewport:{ width,height:950 } })
    const errors=[]
    page.on('pageerror',e => errors.push(e.message))
    await page.goto('http://127.0.0.1:5184/tests/plans-preview.html')
    await page.getByRole('heading',{name:'Ciclo Trimestral',exact:true}).waitFor()
    assert.equal(await page.locator('article').count(),5)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,`Overflow at ${width}px`)
    const overflow = await page.locator('article button, label, input, select').evaluateAll(nodes => nodes.filter(e => e.scrollWidth > e.clientWidth+2).map(e=>e.textContent))
    assert.deepEqual(overflow,[],`Text overflow at ${width}px`)
    await page.getByRole('button',{name:'Pagar em 3 parcelas',exact:true}).click()
    await page.getByRole('status').filter({hasText:'Trimestral: installments'}).waitFor()
    await page.getByRole('button',{name:'Solicitar uma avaliação inicial',exact:true}).click()
    await page.getByRole('status').filter({hasText:'Solicitar avaliação inicial'}).waitFor()
    assert.deepEqual(errors,[])
    await page.screenshot({ path:join(output,`planos-${width}.png`),fullPage:true })
    await page.close()
  }
  console.log(`Desktop/mobile QA passed. Screenshots: ${output}`)
} finally { await browser.close() }
