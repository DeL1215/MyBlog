export const siteConfig = {
  name: '丹尼盧',
  /** 網站標題，顯示在瀏覽器分頁和分享連結上 */
  title: "丹尼盧's blog",
  description: '丹尼盧的個人網站：作品、比賽、證照、學歷、工作經歷與文章。',
  email: 'dennyluu1215@gmail.com',
  github: 'https://github.com/DeL1215',
  /** 頭像。直接覆蓋 public/images/avatar.webp，或改成別的路徑；設為 null 會顯示空的圓圈。 */
  avatar: '/images/avatar.webp' as string | null,
  /** 頭像旁的小對話框，寫幾個字就好；留空就不顯示 */
  status: '努力中',
  /** 履歷 PDF。檔案放進 public/ 後填入路徑，例如 '/resume.pdf'；null 時不顯示連結。 */
  resumePdf: null as string | null,
  /** 首頁的自我介紹，一個字串是一段，用 ~~ 包起來的字會畫刪除線。 */
  intro: [
    '19 歲，目前就讀台灣科技大學電子工程系一年級。',
    '平時喜歡~~vibe coding~~寫一些有趣的專案，最近正在規劃我的寒假。',
  ],
};
