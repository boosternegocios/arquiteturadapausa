import {test} from 'node:test'
import assert from 'node:assert/strict'
import {notebookDeliverySummary} from '../src/lib/notebookSummary.js'
import {notebookRulesPreset} from '../src/lib/notebooks.js'

test('notebook summaries follow fixed slots, intervals, diagnosis/purchase anchor and changes to saved plan rules',()=>{
  const plan={name:'Meu plano',is_active:true,notebook_count:3,notebook_start:'diagnosis',notebook_rules:notebookRulesPreset('ciclo-trimestral')}
  assert.match(notebookDeliverySummary(1,[plan])[0].text,/2º envio, 30 dias após a conclusão/)
  const changed={...plan,notebook_start:'purchase',notebook_rules:{...plan.notebook_rules,interval_days:7}}
  assert.match(notebookDeliverySummary(1,[changed])[0].text,/7 dias após a confirmação do pagamento/)
  assert.match(notebookDeliverySummary(10,[plan])[0].text,/mental.*predominante/)
  assert.deepEqual(notebookDeliverySummary(6,[plan]),[])
  assert.deepEqual(notebookDeliverySummary(1,[{...plan,notebook_count:0}]),[])
})
test('crisis assets are described as member access and excluded from adaptive emails',()=>{
  const plan={name:'Anual',is_active:false,notebook_count:12,notebook_start:'diagnosis',notebook_rules:{...notebookRulesPreset('jornada-anual'),crisis:[5,6,7]}}
  const crisis=notebookDeliverySummary(6,[plan])[0]
  assert.equal(crisis.kind,'crisis')
  assert.match(crisis.text,/Não é enviado/)
  assert.match(crisis.name,/pausado para novas compras/)
  assert.match(notebookDeliverySummary(1,[plan])[0].text,/2º e o 12º/)
})
