import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

// Run the real moveKanbanCard of ViewControls.vue with a controlled server answer.
function moveCard(callResult) {
  const source = readFileSync('src/components/ViewControls.vue', 'utf8')
  const body = 'function moveKanbanCard' + source.split('function moveKanbanCard')[1].split('\nfunction confirmKanbanLostReason')[0]
  const toast = { error: vi.fn() }
  const revertKanbanCardMove = vi.fn()
  const persistKanbanColumnOrder = vi.fn()
  const run = new Function('call', 'props', 'toast', '__', 'revertKanbanCardMove', 'persistKanbanColumnOrder', `${body}\nreturn moveKanbanCard`)
  const move = run(() => callResult, { doctype: 'CRM Deal' }, toast, (text) => text, revertKanbanCardMove, persistKanbanColumnOrder)
  return { move, toast, revertKanbanCardMove, persistKanbanColumnOrder }
}

describe('kanban card move', () => {
  it('shows the reason the server gave when the move is refused, and puts the card back', async () => {
    const reason = 'Nem léphet tovább: Várakozó → Fizetett. Hiányzik (Ellenőrzés): Előleg'
    const { move, toast, revertKanbanCardMove } = moveCard(Promise.reject({ messages: [reason] }))
    move({ item: 'DEAL-1' }, { status: 'Fizetett' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(toast.error).toHaveBeenCalledWith(reason)
    expect(revertKanbanCardMove).toHaveBeenCalled()
  })

  it('keeps the generic text when the error carries no message', async () => {
    const { move, toast, revertKanbanCardMove } = moveCard(Promise.reject(new Error('network')))
    move({ item: 'DEAL-1' }, { status: 'Fizetett' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(toast.error).toHaveBeenCalledWith('Could not move the card. Reverting.')
    expect(revertKanbanCardMove).toHaveBeenCalled()
  })

  it('stores the column order when the move works', async () => {
    const { move, toast, persistKanbanColumnOrder } = moveCard(Promise.resolve({}))
    move({ item: 'DEAL-1', kanban_columns: ['x'] }, { status: 'Fizetett' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(persistKanbanColumnOrder).toHaveBeenCalledWith(['x'])
    expect(toast.error).not.toHaveBeenCalled()
  })
})
