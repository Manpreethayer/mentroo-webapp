export type SketchPoint = [number, number];
export interface SketchStroke {
  ink: string;
  marker: boolean;
  points: SketchPoint[];
}

/**
 * Start a board on this device (no account, no server) and open it. Used by the landing page
 * and by guests who want a board of their own after joining someone else's.
 */
export async function startDeviceBoard(strokes?: SketchStroke[]) {
  const { createBoard } = await import('./store');
  const board = strokes?.length
    ? await (await import('./sketch')).createSketchBoard(strokes)
    : await createBoard();
  window.location.assign(`/local/board?id=${board.id}`);
}

/** Invite someone who just took part in another person's board to start their own. */
export async function inviteToOwnBoard() {
  const { toast } = await import('sonner');
  toast('Thanks for joining', {
    description: 'Start a board of your own. It’s free, with no sign-up.',
    duration: 12_000,
    action: { label: 'Start a board', onClick: () => void startDeviceBoard() },
  });
}
