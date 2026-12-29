import { makePond, type Order } from './pond';

const take = makePond((reply, move) => (postMessage as unknown as (reply: unknown, move: Transferable[]) => void)(reply, move));
addEventListener('message', ({ data }: MessageEvent<Order>) => take(data));
