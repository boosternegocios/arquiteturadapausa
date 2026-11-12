import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { planTemplates } from '../src/lib/planTemplates.js'
import { cyclePayloadFromForm } from '../src/lib/planCatalog.js'

// Generated from the same templates and validation used by the admin editor.
const notebookMigration = (await readFile(new URL('../supabase/migrations/20261104010000_notebook_tracks.sql', import.meta.url), 'utf8'))
  .replace(/^BEGIN;\s*/, '').replace(/\s*COMMIT;\s*$/, '')
const plans = planTemplates.map((template, index) => {
  const form = structuredClone(template)
  if (form.slug === 'jornada-anual') form.notebook_rules.crisis = [5, 6, 7]
  return {
    slug: form.slug, name: form.name, description: form.description,
    evaluation_credits: Number(form.evaluation_credits), amount_cents: Math.round(Number(form.price) * 100),
    currency: 'BRL', mercado_pago_title: form.name, sort_order: index + 1,
    is_active: false, ...cyclePayloadFromForm(form),
  }
})
const columns = Object.keys(plans[0])
// No notebooks on these two plans, but keep a uniform recordset shape.
if (!columns.includes('notebook_rules')) columns.push('notebook_rules')
const sql = `-- Cadastro dos cinco planos para revisão. Novos planos começam pausados.
-- Reexecução preserva IDs, compras e o estado ativo/pausado de planos existentes.
BEGIN;

DO $setup$
BEGIN
  IF to_regclass('public.plan_enrollments') IS NULL THEN
    RAISE EXCEPTION 'A migração de ciclos (20261103010000_plan_cycles.sql) precisa ser aplicada primeiro.';
  END IF;
  IF to_regprocedure('public.choose_plan_notebook(jsonb,integer,jsonb,integer[])') IS NULL THEN
    EXECUTE $notebook_migration$
${notebookMigration.trim()}
$notebook_migration$;
  END IF;
END
$setup$;

WITH modelos AS (
  SELECT * FROM jsonb_populate_recordset(NULL::public.plans, $planos$
${JSON.stringify(plans, null, 2)}
$planos$::jsonb)
)
INSERT INTO public.plans (${columns.join(', ')})
SELECT ${columns.join(', ')} FROM modelos
ON CONFLICT (slug) DO UPDATE SET
${columns.filter(c => !['slug', 'is_active'].includes(c)).map(c => `  ${c} = EXCLUDED.${c}`).join(',\n')};

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT name AS plano, CASE WHEN is_active THEN 'Ativo' ELSE 'Pausado para revisão' END AS status,
  amount_cents / 100.0 AS valor_a_vista, evaluation_credits AS avaliacoes, notebook_count AS cadernos
FROM public.plans
WHERE slug IN ('diagnostico-pontual','ciclo-trimestral','jornada-semestral','jornada-anual','ciclo-diamante')
ORDER BY sort_order;
`
const destination = new URL('../docs/sql/configurar-planos-revisao.sql', import.meta.url)
await mkdir(new URL('.', destination), { recursive: true })
await writeFile(destination, sql)
console.log(destination.pathname)
