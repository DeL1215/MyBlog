/** 開場和換深淺色時的重活在這條執行緒做，鯊魚不用停下來等 */
import { answer } from '../ascii/aside';
import { make, type Question } from './ready';

answer<Question>(async (question) => {
  const made = make(question);
  if (made instanceof OffscreenCanvas) {
    const image = made.transferToImageBitmap();
    return [image, [image]];
  }
  if (Array.isArray(made)) return [made, made.flatMap(({ node, along, across, tone }) => [node, along, across, tone].map(({ buffer }) => buffer as ArrayBuffer))];
  return [made, []];
});
