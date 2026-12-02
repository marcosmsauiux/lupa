import { z } from 'zod'

export const MAX_STATE_BYTES = 512 * 1024
const shortText = z.string().max(160)
const fields = z.record(z.string().regex(/^[af]_[a-z_]+$/), shortText)
const snapshot = z.object({
  date: z.string().datetime(), att: z.number().int().min(0).max(40),
  coreBad: z.boolean(), vClass: z.enum(['v-ok', 'v-warn', 'v-bad']),
  keys: z.partialRecord(z.enum(['dy', 'pvp', 'cagr', 'brick', 'pl', 'roe', 'divida']), z.union([z.number().finite(), z.boolean(), z.null()])),
  why: z.string().max(12000), risk: z.string().max(12000), inputs: fields.nullable(),
}).strict()
const schemas = {
  ativos_perfil_v1: z.object({obj:z.enum(['renda','cresc','equil']),tol:z.enum(['estab','tolera','foco']),uso:z.enum(['reinv','renda','depois'])}).strict(),
  ativos_analises_v1: z.array(z.object({ticker:z.string().min(1).max(40),type:z.enum(['fii','acao']),snapshots:z.array(snapshot).min(1).max(500)}).strict()).max(250),
  ativos_consent_v1: z.literal(1),
  ativos_form_v1: z.record(z.string().regex(/^(type|[af]_[a-z_]+)$/), shortText),
  lupa_watched_v1: z.record(z.string().min(1).max(300), z.literal(1)),
  lupa_notas_video_v1: z.record(z.string().min(1).max(300), z.string().max(12000)),
  lupa_reflect_i: z.number().int().min(0).max(5),
  lupa_account_v1: z.object({name:z.string().trim().min(1).max(100)}).strict(),
  lupa_draft_v1: z.object({why:z.string().max(12000),risk:z.string().max(12000),ticker:z.string().max(40).optional(),type:z.enum(['fii','acao']).optional()}).strict(),
}
export const STATE_KEYS = Object.keys(schemas)
export type LupaState = Record<string, string>

export function validateState(input: unknown): LupaState {
  const map = z.record(z.string(),z.string()).parse(input)
  if (Buffer.byteLength(JSON.stringify(map),'utf8') > MAX_STATE_BYTES) throw new Error('STATE_TOO_LARGE')
  for(const [key,value] of Object.entries(map)) {
    if (!Object.hasOwn(schemas,key)) throw new Error('UNKNOWN_KEY')
    schemas[key as keyof typeof schemas].parse(JSON.parse(value))
  }
  return map
}

export const stateWriteSchema = z.object({revision:z.number().int().nonnegative().max(2147483646),state:z.unknown()}).strict()
