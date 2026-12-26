/** 首頁的一行式清單。沒有資料的區塊不會顯示。 */
export interface Entry {
  /** 選填：時間，例如 '2025'、'2023–2025' 或 '高二' */
  date?: string;
  name: string;
  /** 選填：名稱下面的小字，例如題目或職類 */
  note?: string;
  /** 選填：名次、級別、科系或角色 */
  detail?: string;
  /** 選填：相關連結 */
  url?: string;
}

export const competitions: Entry[] = [
  { date: '大一', name: 'AI CUP 2026', note: '太陽能板瑕疵檢測與根因分析', detail: '前 10%' },
  { date: '高三', name: '專題競賽', note: '大安高工資訊科', detail: '第二名' },
  { date: '高二', name: '全國技能競賽', note: '商務軟體設計', detail: '全國第三名' },
  { date: '高二', name: '全國技能競賽北區分區賽', note: '商務軟體設計', detail: '北區第二名' },
];

export const certificates: Entry[] = [
  { date: '大一', name: 'iPAS AI 應用規劃師', detail: '中級' },
  { date: '高二', name: 'iPAS AI 應用規劃師', detail: '初級' },
  { date: '高一', name: 'iPAS 資訊安全工程師', detail: '初級' },
  { date: '高一', name: '電腦硬體裝修技術士', detail: '丙級' },
];

export const jobs: Entry[] = [
  { name: '補習班打雜 ≈ 不存在' },
];

export const education: Entry[] = [
  { date: '目前', name: '國立台灣科技大學', detail: '電子工程系' },
  { date: '畢業', name: '臺北市立大安高工', detail: '資訊科' },
];
