---
title: Loqux
description: 用來快速搭建語音助理和 VLM 機器人的 Python 套件。寫法簡單，沒有 AI 背景也能上手。
date: '2026-12'
tools:
  - Python
  - Claude
  - ElevenLabs
role: 個人作品
cover: /images/loqux.webp
coverAlt: Loqux 的標誌：用像素畫成的戴頭盔人像，旁邊是套件名稱
repositoryUrl: https://github.com/DeL1215/loqux
---

Loqux 是我做的 Python 套件，主要用來快速搭建簡單的語音助理，以及由視覺語言模型（VLM）驅動的機器人。寫法簡單明瞭，沒有 AI 相關背景也能很快上手。

做出來的助理會聽、會看，也會動。你可以拿著杯子問它「我手上拿的是什麼？」，也可以叫機器人往前走一公尺，它會開口回答，同時執行你寫的程式。

![在終端機執行 loqux run 的畫面：上方是彩色字元畫成的人像，下方是一段範例對話](../../assets/loqux-terminal.png)

## 寫法

要寫的只有兩樣：一段提示詞，說明它是誰；幾個 Python 函式，代表它能做的動作。以一台有輪子的小機器人為例：

```python
from typing import Literal
from loqux import Peripherals, VoiceAgent

agent = VoiceAgent(
    prompt="You are Pixel, a small robot on wheels.",
    mode="voice_control",
    peripherals=Peripherals(),  # 預設的麥克風、喇叭和鏡頭
)

@agent.command
def move(direction: Literal["forward", "back"], meters: float):
    """Drive forward or back. At most 2 meters."""
    print(f"Moving {direction} {meters} m")  # 換成控制馬達的程式

agent.open(keep_open=True)
agent.run()
```

對它說「go forward one meter」，它就會呼叫 `move(direction="forward", meters=1.0)`。

動作不用另外設定。函式的參數和說明文字怎麼寫，模型就怎麼理解；參數不符合型別時，Loqux 會擋下來請模型重試。函式也能回傳結果，例如感測器量到的距離，讓它根據結果回答。

## Loqux 處理的部分

語音辨識、語言模型和語音合成都有現成的服務，難的是把它們接起來，還要讓對話順暢。這些細節由套件負責：

- **縮短等待**：你還在說話，聲音就已經送去辨識；模型寫完第一句就先念出來，不用等整段寫完。
- **判斷你說完了沒**：人說話會停頓，只看安靜多久很容易搶話。Loqux 主要依據說話的內容判斷，再確認麥克風真的安靜下來。
- **看到當下的畫面**：每次說完話就拍一張照片，和那句話一起交給模型。對話中只保留最近兩張，聊久了也不會越來越慢。
- **不會自問自答**：喇叭播放時暫停聆聽，避免把自己的聲音當成問題。代價是不能用說話打斷它，要按鍵或由程式停止。
- **應付斷線**：網路中斷時會通知你的程式，讓機器人先停下來；恢復後自動重新連線。

## 適合什麼

Loqux 只做人和裝置當面對話，所以程式可以很短。模型都在雲端執行，不需要 GPU，筆電或單板電腦就能跑，但一定要有網路。

它目前只支援 Claude 和 ElevenLabs。如果要做電話客服、網頁語音，或想在自己的電腦上跑模型，通用的語音框架會更合適。

## 目前狀態

2026 年 12 月在 PyPI 發布第一個 beta 版，可以在 Windows 和 Linux 上使用，採 Apache 2.0 授權。1.0 版之前，用法還可能調整。

```bash
pip install loqux
```
