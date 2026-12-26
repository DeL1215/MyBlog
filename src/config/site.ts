export const siteConfig = {
  name: '丹尼盧',
  description: '丹尼盧的個人網站：作品、比賽、證照、學經歷與文章。',
  email: 'dennyluu1215@gmail.com',
  github: 'https://github.com/DeL1215',
  /** 頭像。直接覆蓋 public/images/avatar.webp，或改成別的路徑；設為 null 會顯示空的圓圈。 */
  avatar: '/images/avatar.webp' as string | null,
  /** 履歷 PDF。檔案放進 public/ 後填入路徑，例如 '/resume.pdf'；null 時不顯示連結。 */
  resumePdf: null as string | null,
  /** 首頁的自我介紹，一個字串是一段。 */
  intro: [
    '目前就讀台灣科技大學電子工程系，畢業於大安高工資訊科。主要做嵌入式系統和 AI 應用。',
    '以前在畫室學過多年繪畫，現在也還在創作。平常喜歡看劇、玩遊戲。',
  ],
};
