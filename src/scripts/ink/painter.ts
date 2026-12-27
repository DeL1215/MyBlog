/** 換深淺色時，另一種顏色的紙在這條執行緒做好，鯊魚不用停下來等 */
import { answer } from '../ascii/aside';
import { makeTooth } from './paper';

answer<Parameters<typeof makeTooth>>(async (size) => {
  const tooth = makeTooth(...size).transferToImageBitmap();
  return [tooth, [tooth]];
});
