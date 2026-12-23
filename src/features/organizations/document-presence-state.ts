import { z } from 'zod'

export const sessionKey = z.uuid()
const positionSchema=z.object({revision:z.int().positive(),line:z.int().min(1).max(8001)})
export type Position=z.infer<typeof positionSchema>
export type Snapshot={count:number;positions:Position[]}

export function summarizePresence(state:Record<string,unknown[]>,own:string):Snapshot{
  const sessions=Object.entries(state).filter(([id,entries])=>id!==own&&sessionKey.safeParse(id).success&&entries.length>0)
  const positions=sessions.flatMap(([,entries])=>{
    const parsed=positionSchema.safeParse(entries.at(-1))
    return parsed.success?[parsed.data]:[]
  })
  return {count:sessions.length,positions}
}
