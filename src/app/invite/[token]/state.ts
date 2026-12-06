/** What the invitation forms get back. Apart from actions.ts: a 'use server' file exports only functions. */
export type JoinState = {
  error: string | null
  fields?: { fullName?: string; password?: string }
}

export const idleJoinState: JoinState = { error: null }
