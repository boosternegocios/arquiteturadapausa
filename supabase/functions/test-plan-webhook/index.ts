import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { handlePlanTest } from '../_shared/plan-test-handler.ts'

serve(handlePlanTest)
