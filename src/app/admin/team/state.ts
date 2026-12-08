/**
 * What the invite form gets back. Apart from the actions module because a
 * 'use server' file may only export async functions (see ../action-state.ts).
 */
export type InviteState = {
  /** Something failed and nothing useful happened. */
  error: string | null
  /** The address box itself is wrong. */
  emailError?: string
  /** It worked, or worked in part: what the admin should know. */
  notice?: { tone: 'success' | 'warning'; text: string }
}

export const idleInviteState: InviteState = { error: null }

export type RowActionResult = { error: string | null }
