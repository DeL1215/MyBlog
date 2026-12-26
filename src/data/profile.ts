/** 首頁的一行式清單。沒有資料的區塊不會顯示。 */
export interface Entry {
  /** 年份或期間，例如 '2025' 或 '2023–2025' */
  date: string;
  name: string;
  /** 名次、發證單位、科系或角色 */
  detail: string;
  /** 選填：相關連結 */
  url?: string;
}

// 範例：{ date: '2025', name: '比賽名稱', detail: '第二名' },
export const competitions: Entry[] = [];

// 範例：{ date: '2025', name: '證照名稱', detail: '發證單位' },
export const certificates: Entry[] = [];

export const experience: Entry[] = [
  { date: '目前', name: '國立台灣科技大學', detail: '電子工程系' },
  { date: '畢業', name: '臺北市立大安高工', detail: '資訊科' },
];
