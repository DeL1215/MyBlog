---
title: LLM Dataset Generator
description: 給它幾筆範例，它就請語言模型照著格式一直產生訓練資料的小工具。
struck: 幫助不大又很燒錢的專案
date: '2025-07'
tools:
  - Python
  - LangChain
  - CustomTkinter
role: 個人作品
cover: /images/llm-dataset-generator.webp
coverAlt: LLM Dataset Generator 的視窗：左邊選模型、填範例和數量，右邊顯示執行日誌
repositoryUrl: https://github.com/DeL1215/LLM-Dataset-Generator
---

微調語言模型需要很多格式一樣的資料，一筆一筆寫很花時間。這個小工具讓語言模型代勞：貼上兩三筆範例，它就照著同樣的格式一批一批產生。

## 怎麼用

先選模型，可以接 OpenAI 或 OpenRouter。接著貼上範例，需要的話再補充要求，例如「語氣專業且禮貌」。最後設定每批幾筆、總共跑幾次，按下執行。

每跑完一批就會寫進檔案，中途停止也不會白跑。右邊的日誌會顯示進度、累計筆數和錯誤，第一次執行時還會印出完整的提示詞，方便檢查。

產生的過程在背景執行，視窗不會卡住，隨時可以按停止。

## 每批不能太多

試過之後，每批 10 到 30 筆比較剛好，太多或太少都容易重複。範例至少要兩三筆，不然格式很容易跑掉。

## 還不夠好的地方

它把模型的回答直接用文字切開，沒有檢查每一筆是不是正確的 JSON。所以格式偶爾會壞掉，要自己修，輸出的文字檔也要再手動整理成 JSON。

各批之間也不知道彼此寫過什麼，跑得越多，越可能出現重複的內容。
