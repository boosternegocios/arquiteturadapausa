import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareBrandEmail} from '../docs/n8n/email-brand.mjs'
import {runInNewContext} from 'node:vm'

const sample={event_key:'test',is_test:true,user:{email:'test@example.com',name:'<script>nome</script>'}}
test('portable renderer works in a restricted Code sandbox without a global URL constructor',()=>{
  const payload={...sample,event:'notebook_due',notebook:{title:'Mental',asset_url:'https://example.com/mental.pdf'}}
  const result=runInNewContext(`(${prepareBrandEmail.toString()})(payload)`,{payload})
  assert.equal(result.template_id,5)
})
test('brand email preserves recipient, escapes data, uses site fonts/colors and one primary CTA',()=>{
  for(const slug of ['diagnostico-pontual','ciclo-trimestral','jornada-semestral','jornada-anual']){
    const result=prepareBrandEmail({...sample,event:'plan_purchased',plan:{slug,name:'Plano',cancellation_policy:'Política da compra original'}})
    assert.equal(result.recipient,'test@example.com')
    for(const color of ['#39E3BD','#E96197','#004A4B','#F8F3E9'])assert(result.html.includes(color))
    assert(result.html.includes("'Antonio'"));assert(result.html.includes("'Sora'"))
    assert(result.html.includes('&lt;script&gt;nome&lt;/script&gt;'))
    assert.equal((result.html.match(/class="email-button"/g)||[]).length,1)
    assert(result.html.length<100000)
    assert(!result.html.includes('www.arquiteturadapausa.com.br'))
    if(slug!=='diagnostico-pontual')assert(result.html.includes('Política da compra original'))
    if(slug==='jornada-anual')assert(result.html.includes('receberá um vídeo'))
  }
})
test('actual selected title is used for fixed notebooks; welcome file and auth confirmation cannot be faked with generic CTAs',()=>{
  const result=prepareBrandEmail({...sample,event:'notebook_due',notebook:{title:'A Relação com o Tempo',asset_url:'https://example.com/book.pdf?a=1&b=2'},evaluation:{primary_fatigue:'mental'}})
  assert(result.html.includes('Cansaço Mental'))
  assert(result.html.includes('“A Relação com o Tempo”'))
  assert(!result.html.includes('Cansaço A Relação'))
  assert.equal(result.requires_pdf,true)
  assert(result.html.includes('book.pdf?a=1&amp;b=2'))
  assert.throws(()=>prepareBrandEmail({...sample,event:'email_confirmation'}),/link real/)
  assert.throws(()=>prepareBrandEmail({...sample,event:'welcome_notebook'}),/ainda não foi cadastrado/)
  const confirmed=prepareBrandEmail({...sample,event:'user_email_confirmed'})
  assert.equal(confirmed.template_id,2)
})
