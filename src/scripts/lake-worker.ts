import { makeBed, type BedOrder } from './lake-bed';

const take = makeBed((reply, move) => (postMessage as unknown as (reply: unknown, move: Transferable[]) => void)(reply, move));
// 丟到外面，網頁那側的 onerror 才收得到
addEventListener('message', ({ data }: MessageEvent<BedOrder>) => { take(data).catch((error) => setTimeout(() => { throw error; })); });
