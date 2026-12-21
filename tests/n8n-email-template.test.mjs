import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

test('Gmail preparation covers all 13 events, recipient override, safe HTML, evaluation links and PDF validation',async()=>{
  const source=await readFile(new URL('../docs/n8n/preparar-email.txt',import.meta.url),'utf8')
  const execute=new Function('$input',source)
  const run=input=>execute({first:()=>({json:input})})
  const events=['user_registered','fatigue_assessment_started','assessment_draft_stale','fatigue_assessment_completed','plan_requested','plan_purchased','notebook_due','radar_recalibration_due','kit_fulfillment_due','individual_session_due','group_meeting_due','plan_cycle_ended','mentorship_application']
  for(const event of events){
    const b={event,event_key:'stable-key',is_test:true,user:{email:'test@example.com',name:'<b>Test</b>'},plan:{name:'Example'},payload:{evaluation_id:'evaluation-1'},...(event==='notebook_due'?{notebook:{asset_url:'https://example.invalid/signed',title:'Mental'}}:{})}
    const result=run({body:b})[0].json
    assert.equal(result.recipient,'test@example.com')
    assert.ok(result.subject.startsWith('[TESTE] '))
    assert.ok(result.html.includes('&lt;b&gt;Test&lt;/b&gt;'))
    assert.ok(!result.html.includes('<b>Test</b>'))
    if(event==='fatigue_assessment_completed')assert.ok(result.html.includes('https://app.arquiteturadapausa.com/creditos'))
    assert.equal(result.event_key,'stable-key')
  }
  assert.throws(()=>run({body:{event:'notebook_due',event_key:'a',user:{email:'a@example.com'}}}),/endereço do PDF/)
})
