/** 把一次性的重活交給另一條執行緒，做完就收掉；這邊的動畫照常動 */
export function aside<Answer>(worker: Worker, question: unknown) {
  return new Promise<Answer>((done, failed) => {
    worker.onmessage = ({ data }: MessageEvent<Answer>) => { done(data); worker.terminate(); };
    worker.onerror = (event) => { failed(new Error(event.message || 'worker')); worker.terminate(); };
    worker.postMessage(question);
  });
}

/** 在另一條執行緒那一側：算出答案，搬得動的就直接搬回去，不用複製 */
export function answer<Question>(work: (question: Question) => Promise<[answer: unknown, move: Transferable[]]>) {
  addEventListener('message', async ({ data }: MessageEvent<Question>) => {
    try {
      const [result, move] = await work(data);
      (postMessage as unknown as (result: unknown, move: Transferable[]) => void)(result, move);
    } catch (error) {
      // 丟到外面，另一側的 onerror 才收得到
      setTimeout(() => { throw error; });
    }
  });
}
