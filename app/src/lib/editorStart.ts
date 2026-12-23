// How a screen tells the timeline editor where to start. Every time is in seconds of the file that opens: the finished
// version, or the original footage when `original` (its link) is given. The two are different lengths, so a time of one is never used on the other.
export type EditorStart = { at?: number; range?: { start: number; end: number }; clip?: { name: string; url: string }; original?: string };
/** Campaign times are of the original footage. While the editor can only start on a finished version, nothing offers to open them. */
export const OPENS_ORIGINAL: boolean = false;
